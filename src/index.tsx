/** The "Show Battery Health" command: a list with one row per battery value. */
import { Action, ActionPanel, Cache, Color, Icon, Keyboard, List } from "@raycast/api";
import { useEffect, useState } from "react";
import { buildRows, readBattery, type Reading, type Row, type RowId } from "./battery";

/** Keeps the last reading, so the list has something to show while a new one loads. */
const cache = new Cache();
const CACHE_KEY = "reading";

const icons: Record<RowId, Icon> = {
  time: Icon.Clock,
  level: Icon.Battery,
  power: Icon.Bolt,
  condition: Icon.Heartbeat,
  charge: Icon.BatteryCharging,
  cycles: Icon.ArrowClockwise,
  health: Icon.Gauge,
  source: Icon.Plug,
};

const conditionColors: Record<string, Color> = {
  Good: Color.Green,
  Fair: Color.Yellow,
  Poor: Color.Red,
};

function getCachedReading(): Reading | undefined {
  const json = cache.get(CACHE_KEY);
  return json ? (JSON.parse(json) as Reading) : undefined;
}

/** The value on the right of a row. The condition is shown as a coloured tag. */
function getAccessory({ id, value }: Row): List.Item.Accessory {
  const color = id === "condition" ? conditionColors[value] : undefined;
  return color ? { tag: { value, color } } : { text: value };
}

export default function Command() {
  const [reading, setReading] = useState(getCachedReading);
  const [error, setError] = useState<string>();
  const [isLoading, setIsLoading] = useState(true);

  async function load(knownDesign?: number | null) {
    setIsLoading(true);

    try {
      const latest = await readBattery(knownDesign);
      cache.set(CACHE_KEY, JSON.stringify(latest));
      setReading(latest);
      setError(undefined);
    } catch (caught) {
      setReading(undefined);
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setIsLoading(false);
    }
  }

  // Read once when the command opens.
  useEffect(() => {
    load(reading?.design);
  }, []);

  // A manual refresh also re-reads the design capacity, in case the battery was replaced.
  const refreshAction = (
    <Action
      title="Refresh"
      icon={Icon.ArrowClockwise}
      shortcut={Keyboard.Shortcut.Common.Refresh}
      onAction={() => load()}
    />
  );

  return (
    <List isLoading={isLoading}>
      {error && (
        <List.EmptyView
          icon={Icon.Warning}
          title="Could not read the battery"
          description={error}
          actions={<ActionPanel>{refreshAction}</ActionPanel>}
        />
      )}
      {reading &&
        buildRows(reading).map((row) => (
          <List.Item
            key={row.id}
            icon={icons[row.id]}
            title={row.title}
            accessories={[getAccessory(row)]}
            actions={
              <ActionPanel>
                <Action.CopyToClipboard title="Copy Value" content={row.value} />
                {refreshAction}
              </ActionPanel>
            }
          />
        ))}
    </List>
  );
}
