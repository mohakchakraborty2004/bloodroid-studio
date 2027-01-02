# Use a cloud phone

**Devices → Start cloud phone** runs Android 14 at
[InstaBox](https://instabox.sh), a separate company, under your own account.
It is optional. Without it Studio contacts nobody and starts nothing.

1. Create an API key at `dashboard.instabox.sh/api-keys`. New accounts must
   add a card, also on the free plan.
2. Open a project and choose **Devices → Start cloud phone**. Paste the key.
   Studio creates one machine named `bloodroid-phone` from the `android`
   template and selects it in the toolbar once Android has started.
3. Use Run, Debug, Logcat and View screen as for a connected phone. Builds
   stay on your computer. Only the APK goes to the phone.
4. **Stop cloud phone** pauses it and keeps your apps. Closing Studio does the
   same. **Remove cloud phone** deletes the machine and the saved key.

## Limits

- There is no Google Play, and apps with only ARM native code do not run.
- Every action waits for the network. Far from the phone, taps and the live
  screen lag.
- InstaBox sets the limits and prices of your plan. In January 2027 the free
  plan had one machine, paused it after 30 minutes without activity and ended
  a run after two hours. Start it again when that happens.
- If Studio cannot reach InstaBox when it closes, the phone runs until
  InstaBox pauses it.
- It needs `curl` and OpenSSH, which macOS and Ubuntu desktops include.

## What is stored and sent

The key is in `BS_DATA/cloud/instabox.key`, readable only by your user
account. It goes to `curl` through standard input, never as an argument.

ADB travels through an SSH connection with a new key for each start. InstaBox
signs that key for ten minutes, `ssh` checks the server against the
certificate authority InstaBox returned, and Studio deletes the key once the
connection is open. The phone is then reachable on a local port, so other
programs on your computer can use it too, as with an emulator.

## Native API and tests

`build/cloud` is a one-shot worker. The router calls it only for these
requests, when a key is saved, or at shutdown while a phone is connected. The
only process that stays is `ssh`, until you stop the phone.

| Request | Fields |
|---|---|
| `cloud` | `action` is `start`, `stop` or `remove`. The first `start` takes `apiKey`. `remove` needs `confirm`. Returns `ok` with the `serial`, or `log`. |
| `devices` | Adds `cloud` with `state` (`ready` or `stopped`) and `serial` when a key is saved. This does not contact InstaBox. |

`node --test tests/cloud.test.cjs` runs the worker against scripted `curl`,
`ssh` and `adb`. `tests/cloud-ui.test.cjs` covers the controls. Neither needs
an account.
