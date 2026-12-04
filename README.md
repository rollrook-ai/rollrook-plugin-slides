# rollrook-plugin-slides

Slides for RollRook: the assistant turns your notes, documents and figures into presentation decks, with charts, pictures and slides of its own design drawn in HTML and CSS. Decks follow RollRook's light and dark theme, present full screen or in the window, and save as PDF. It is for anyone who would rather describe a talk than lay one out, and installs from RollRook's plugin market as `rollrook.slides`.

![A chart slide in a deck, with groups and History in the list](screenshots/chart-light.png)

![The same deck in the dark theme](screenshots/chart-dark.png)

![A slide with a picture beside the text](screenshots/image-dark.png)

![The list folded away, for a wider slide](screenshots/collapsed-light.png)

![Presenting](screenshots/present-dark.png)

## Usage

Ask the assistant things like "make a ten-slide deck from this report", "add a chart of the quarterly numbers after slide 3" or "make this slide shorter". Its reply carries an Open button that shows the deck; while the page is open, the assistant knows which deck and slide you are looking at. Drag decks into groups in the list, and archive old ones to History, from where they can be restored.

Each slide runs in a sandbox with no network access, so a deck can only show what it carries: its text, its own markup and the pictures kept with it.

To build it:

    npm install
    npm run dev          # the views in a browser, against the SDK's mock host and made-up sample decks
    npm test
    npm run build        # dist/, the plugin folder RollRook loads
    npm run pack         # rollrook.slides-1.0.2.rrplugin
    npm run screenshots  # screenshots/, rendered from the sample decks in a headless browser

It depends on [@rollrook-ai/sdk](https://github.com/rollrook-ai/rollrook-sdk) and its command line. See the SDK's [protocol](https://github.com/rollrook-ai/rollrook-sdk/blob/main/docs/protocol.md) for how views and the assistant's tools work.
