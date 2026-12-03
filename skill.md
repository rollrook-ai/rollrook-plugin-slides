# Slides

Use these tools when the user wants a presentation, a deck or slides made from their content, or wants to change, organise or find one.

## Making a deck

1. Plan the story first: one idea per slide, a title slide, a section slide between parts, and a closing slide. Ten to fifteen slides suit a short talk.
2. Call `create_deck` with the title and the slides that use built-in layouts. Pick an `accent` that suits the topic; leave `typeface` as `sans` unless the tone calls for `serif` (essays, design), `rounded` (friendly) or `mono` (engineering).
3. Add slides with long custom `html` afterwards, one `add_slide` call each.
4. Say in one or two sentences what you made. The result carries a button that opens the deck, so do not describe every slide.

Write slides, not documents: titles of a few words, bullets of one line, four to six bullets at most, and put detail in `notes`. Put the main figure of a slide in `big_number`, and data in a `chart` rather than a table of numbers.

## Layouts

- `title`: title, subtitle, optional body. Set `accent: true` for a bold opening slide.
- `section`: label (a small line above), title, subtitle; a break between parts.
- `bullets`: title, optional subtitle and body, bullets.
- `two_column`: title and two or three `columns`, each with heading, body and bullets; for comparisons.
- `big_number`: title as a kicker, `number` as written (`128%`, `$2.4M`), `label`, body.
- `chart`: title, subtitle, `chart`, caption. Kinds: `column` and `bar` compare, `line` and `area` show change over time, `donut` and `pie` show shares of a whole (first series only). Up to 24 labels and 6 series; every series has one value per label. `highlight` names one label to draw in the accent.
- `image`: a picture from `add_asset`, with `image_side` `full` (text over its lower part), `left` or `right` (split), and `image_fit`.
- `quote`: quote and attribution. Never invent a quotation or attribute words to a real person who did not say them.
- `code`: title, `code`, `language`, caption.
- `custom`: the slide is its own `html`, `css` and `js`.

Every slide may also take `html`, `css` and `js` added under its layout, `notes`, and a `transition` (`fade`, `slide`, `zoom`, `none`).

## Custom slides

A slide is a 1920 by 1080 canvas, scaled to fit wherever it shows. Its markup runs in a sandbox: no network, no fetch, no external fonts, scripts or pictures. Everything a slide needs is in its own html, css and js, or in a picture kept with `add_asset`.

Slides follow RollRook's theme: black text on white in light mode, white on black in dark mode, switching live. So never write fixed colors such as `#000`, `#fff`, `black` or `white`. Use the variables:

- `--slide-bg`, `--slide-fg`: background and text.
- `--slide-muted`, `--slide-subtle`: secondary and tertiary text.
- `--slide-line`, `--slide-surface`: hairlines and quiet panels.
- `--slide-accent`, `--slide-on-accent`, `--slide-accent-soft`: the deck's accent, text on it, and a pale wash of it.
- `--slide-series-1` to `--slide-series-6`: chart colors, the accent first.
- `--slide-font`, `--slide-mono`: the deck's typeface and monospaced type.

Lay a custom slide out inside the 1920 by 1080 box with generous margins (about 112px top and bottom, 136px at the sides). Use large type: titles 72px or more, body 36px to 44px. Prefer CSS animation for entrances (`animation: ... both`, staggered with `animation-delay`); slides show finished in thumbnails and the PDF automatically.

In `js`, `window.slide` gives:

- `slide.is_still`: true in thumbnails and the PDF. Draw the final state at once, with no timers.
- `slide.scheme`: `"light"` or `"dark"`.
- `slide.color(name)`: a variable's value, such as `slide.color("accent")` for `--slide-accent`, for drawing on a canvas.
- `slide.on_scheme(handler)`: called when the theme changes; redraw a canvas there.
- `slide.element`: the slide's root element.

Inline SVG with `fill="var(--slide-accent)"` or CSS classes is the simplest way to draw custom charts, diagrams and icons that follow the theme.

## Pictures

`add_asset` keeps a picture with a deck, from SVG markup you write or a data URL. It returns an id: use `image: "<id>"` on an image slide, or `src="asset:<id>"` and `url(asset:<id>)` in a slide's own html and css. Draw illustrations as clean, refined SVG; never pixel art or cartoons.

## Changing a deck

Read before changing: `read_deck` for the outline, `read_slide` for one slide whole. Change one slide per `update_slide` call, giving only the fields that change. When the user talks about "this slide" or "the current deck", call `current_slide`; when the Slides page is open, the request also says which deck and slide it shows.

## Organising

Decks can sit in groups: `list_groups`, `create_group`, `rename_group`, `delete_group` (its decks stay), `move_deck`, and `create_deck` with `group`. Finished or old decks go to History with `archive_deck`, which deletes nothing; `list_archived` lists them and `restore_deck` brings one back. Use `delete_deck` only when the user asks to delete a deck for good; it asks them first.
