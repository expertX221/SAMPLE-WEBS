# LifeTwin AI — Bluetooth watch test

A web prototype for the LifeTwin AI personal health dashboard, including a direct laptop-to-watch Bluetooth test. It does not require a separate Android application.

## Run locally

Install dependencies and start the Vite development server:

```sh
npm install
npm run dev
```

## Direct Bluetooth test

Open `/bluetooth-test` in desktop Chrome or Edge over HTTPS (or localhost), turn on Bluetooth, wake the watch, and press **Scan for Bluetooth watch**. In the browser picker, select the watch. If the Fastrack app is connected on the phone, temporarily switch off phone Bluetooth so it releases the watch.

The test can display heart-rate and pulse-oximeter data only if the watch exposes the standard Bluetooth GATT services. Sleep is not available through a documented standard profile in this prototype. If the watch connects but shows no supported service, the website cannot read the manufacturer's private protocol.

Measurements in the Bluetooth test remain in the browser tab and are not uploaded. Bluetooth is requested only after the user presses the scan button.

## Deployment

The Vercel project should use the repository root, preset **Vite**, build command `npm run build`, and output directory `dist`. The repository includes a Vercel rewrite for `/bluetooth-test`.
