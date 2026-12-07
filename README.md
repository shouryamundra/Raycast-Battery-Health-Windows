# Raycast Battery Health for Windows

A small [Raycast](https://www.raycast.com) extension that shows the health and status of a Windows laptop battery.

![The Show Battery Health command in Raycast](media/screenshot.png)

Inspired by the macOS [Battery Health](https://www.raycast.com/o1y/battery-health) extension.

## What it shows

| Row              | Meaning                                           |
| ---------------- | ------------------------------------------------- |
| Time Remaining   | Windows' estimate, or time to full while charging |
| Charge Level     | Charge as a percentage                            |
| Power Draw       | Current drain, or charging power while charging   |
| Condition        | Good (80% or more), Fair (60% or more) or Poor    |
| Charge           | Energy left and full capacity, in Wh              |
| Cycle Count      | Charge cycles, if the laptop tracks them          |
| Maximum Capacity | Full capacity compared with the design capacity   |
| Power Source     | Battery or AC adapter                             |

Press <kbd>Enter</kbd> to copy a value and <kbd>Ctrl</kbd> + <kbd>R</kbd> to refresh.

## Install

You need Windows, Raycast and Node.js 22.22.2 or newer.

```powershell
npm install
npm run dev
```

The command **Show Battery Health** appears in Raycast. It stays installed after you stop `npm run dev` with <kbd>Ctrl</kbd> + <kbd>C</kbd>.

## How it works

The values come from the battery classes in Windows Management Instrumentation (`root\wmi`). The design capacity comes from `powercfg /batteryreport`, which writes a temporary file that is deleted straight away.

The battery is read only when you open or refresh the command. Nothing runs in the background and nothing leaves your computer.

Temperature and charger wattage are not shown.

## Development

| Command             | What it does         |
| ------------------- | -------------------- |
| `npm test`          | Runs the tests       |
| `npm run lint`      | Checks code style    |
| `npm run format`    | Formats the code     |
| `npm run typecheck` | Checks types         |
| `npm run build`     | Builds the extension |

Some tests read the real battery, so run them on a laptop.

```
src/battery.ts   reads the battery and builds the rows
src/index.tsx    the Raycast list
test/            tests for battery.ts
```
