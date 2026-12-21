# Prism Duel

A two-player match-three duel in the browser. Both players get the same board, ninety seconds each, and the higher score wins. No install, no account.

**Play:** https://mariam899776.github.io/prism-duel/

## How it works

- **Board:** 8x8, six gem types, generated from a seed so both players in a duel start from the identical layout.
- **Moves:** drag a gem onto a neighbour, or tap one gem and then a neighbour. A swap that does not make a match slides back.
- **Clearing:** three or more in a row or column clears. Gems fall, new ones drop in, and a new match triggers a cascade that multiplies the score (x2, x3, and up so a single move can chain).
- **Scoring:** 60 points a gem, 25 extra for a line longer than three, multiplied by the cascade step.
- **Clock:** 90 seconds, starting at the same moment for both players.
- **Duel:** the room code is in the link, so the friend who opens it lands straight in the same room. Each player sees their own score and the opponent's live score with a bar comparison, then a win, loss or draw screen and a rematch button.
- **Practice:** the same game solo, with the best score kept in local storage.

## Stack

Plain HTML, CSS and JavaScript. Canvas 2D for the board and the piece art, requestAnimationFrame for animation, WebAudio for the clear sound. Rooms sync over MQTT over WebSocket against a public broker, with three brokers tried in order and a fallback message if none answers. Static hosting, no backend.

## Run locally

Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
```

## Credit

Original game, art and code. Not affiliated with, and sharing no assets with, any commercial match-three title.
