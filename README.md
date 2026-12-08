# poe-items

Look up Path of Exile items.

Prices come from [poe.ninja](https://poe.ninja). Live listings come from the official trade API behind [pathofexile.com/trade](https://www.pathofexile.com/trade). This app is separate from Weeknight.

The browser cannot call those sites directly, so this project runs a small local server that asks for the data and returns it.

```bash
npm start
```

Then open http://localhost:5180
