# Webhook inspector

See the webhooks your app receives, read them, and send them again while you fix the bug. Node.js, no dependencies.

## Run it

```bash
npm start
```

Then send something to http://localhost:4000/in/anything and open http://localhost:4000.

```bash
curl -d '{"type":"payment.failed"}' http://localhost:4000/in/billing
```

## What it does

- Shows the method, path, headers and body of each request.
- Searches in paths and bodies.
- Replays a request to your local app, with the same body and headers, so signatures still match.

## Limits

- Requests are kept in memory: the latest 200, lost when you stop the program.
- Replays only go to `localhost`, so a copied webhook cannot reach a real service by mistake.
- A signature with an expiry date can be refused when you replay it later. That is normal.

## Tests

```bash
npm test
```

Built with the help of an AI coding tool (Claude Code).
