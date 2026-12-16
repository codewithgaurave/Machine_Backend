# Mobile and admin release checks

Deploy backend and app changes together. Previous mobile sessions require a fresh sign-in. The app defaults to the development PC at http://192.168.29.234:5000. On a shared Wi-Fi network, use the current PC IPv4 address if it changes. Set API_ORIGIN to the HTTPS deployment address for production builds.

For a USB-connected Android phone on another network, run these commands from machinewala_app with the local backend running.

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" reverse tcp:5000 tcp:5000
flutter run --dart-define=API_ORIGIN=http://127.0.0.1:5000
```

Repeat the reverse command after reconnecting USB. The API and socket share the same origin.

## Test login

Only use a private development server and isolated test data. Set NODE_ENV=development and DEV_FIXED_OTP=true there and restart the server. The shared test code 123456 allows anyone who knows a phone number to sign in as that account. Never enable it on a public server.

## Production login

Set NODE_ENV=production, DEV_FIXED_OTP=false, a private JWT_SECRET, SMS_OTP_URL and SMS_OTP_TOKEN on the backend. The SMS gateway must accept an HTTPS POST with bearer authentication and JSON fields phone (including +91) and otp. A 2xx response means accepted. Without a gateway, production SMS sign-in is unavailable. Ensure MongoDB creates the unique brand key and LoginCode expiry indexes.

## Checks

Run node --test test/privacy.test.js in backend, npm run build in Admin and flutter test in machinewala_app. Backend tests use simulated database records and a loopback HTTP server. Check physical devices in gesture and button navigation modes with the keyboard open. Verify camera permissions, logout, role switching, targeted push notifications and brand moderation on the running test stack. Historical notifications without an explicit recipient or broadcast flag are hidden from mobile users.
