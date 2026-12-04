# Slides

Use these tools when the user wants a presentation, a deck or slides made from their content, or wants to change, organise or find one.

## House style

Decks are academic and restrained: they read like the slides of a research talk, not a marketing deck.

- **Black text on white.** Slides follow RollRook's theme, so the same deck is white on black in dark mode; never set a coloured page background. Leave the deck's `accent` as `ink`, the default, which is plain black or white. Take another accent only when the source material itself uses that colour, and never pick one to suit the topic.
- **Colour only where the source has it.** Keep the emphasis colours the original uses, such as its red or blue italic keywords, and the colours that tell a data chart's series apart. Add none of your own.
- **Left-aligned, large type, little text.** Titles of a few words, one-line bullets, no more than a handful per slide. When a slide is full, split it into two rather than shrink the type. Detail goes in `notes`, never in small print on the slide.
- **Fill the slide.** Content starts right under the title and uses the width and height it has. A block floating in the middle with empty bands above and below, or an empty right half, is a layout to fix.
- **No decoration.** Nothing on a slide is there only to look designed; see the forbidden layouts below.

## Forbidden layouts

Never make these, in built-in layouts or in custom html:

- KPI posters: a big number with a small caption under it, alone or in a row. Write the figure in the title or a bullet instead. The `big_number` layout stays for old decks; do not use it.
- Cards and box grids: three coloured boxes side by side, tiles, panels with a fill or border around each point.
- Numbered big-glyph boxes: a large 1, 2, 3 or icon heading each box.
- Title colour bands: a filled strip or block behind or beside a title, and slides filled with the accent (`accent: true`).
- Decorative short rules and dashes: a short bar over a title, a coloured line beside a heading, a dash before a closing line. No line is drawn unless it separates rows or columns of a table.
- Footer small print: notes, sources or remarks in small type at the foot of a slide. Put them in `notes`.
- Gradients, shadows, glows and rounded tinted panels.
- Icons or emoji as decoration.

Use plain text, a bulleted list, a table, or the original's own figure instead.

## Challenges and designs

When a slide pairs problems with their solutions, such as challenges and the design that answers each, show them as a plain two-column table: the challenge on the left, its design on the right, one pair per row, with hairline rules between the rows and under the header, starting right under the title and filling the slide's width. Make it a `custom` slide, its title in the built-in title style:

```html
<header class="head"><h2 class="title">Challenges and designs</h2></header>
<table class="pairs">
  <thead><tr><th>Challenge</th><th>Design</th></tr></thead>
  <tbody>
    <tr><td>Traces are too large to keep</td><td>Record only the warps that diverge</td></tr>
  </tbody>
</table>
```

```css
.pairs { width: 100%; border-collapse: collapse; font-size: 36px; line-height: 1.3; }
.pairs th { text-align: left; font-weight: 680; padding: 0 32px 20px 0; border-bottom: 2px solid var(--slide-line); }
.pairs td { vertical-align: top; padding: 24px 32px 24px 0; border-bottom: 2px solid var(--slide-line); }
.pairs td:first-child, .pairs th:first-child { width: 42%; }
```

No cards, colour fills or arrows between the columns: the row says which design answers which challenge.

## Converting from an existing PPTX or PDF

When the user gives a deck or paper to turn into slides, the original is the standard. Do not upgrade its design.

- **Titles verbatim.** Keep every title's wording, hierarchy and styling: a section word with a subtitle stays that way, and the original's italics and emphasis colours stay. Drop any coloured band or background behind the title. Fix only an obvious grammar mistake, and tell the user you did.
- **The original's figures, not redrawn ones.** A chart of measured data is always the original picture: never redraw, retype or re-plot it. Architecture diagrams, schematics and tables the original already has are its pictures too, by default. Take them from the file (the images inside a PPTX's `ppt/media`, or the page of a PDF rendered and cropped to the figure) and keep each with `add_asset`.
- **Crop paper captions.** Cut "Figure 3. ..." and similar captions out of a figure taken from a paper; say what matters in the title or the notes.
- **Draw only what the original lacks.** A flow or comparison the original has no picture for may be drawn, as clean SVG in the slide's variables. Drawing a figure the original has is a last resort, and never for measured data.

## Making a deck

1. Plan the story first: one idea per slide, a title slide, a section slide between parts, and a closing slide. Ten to fifteen slides suit a short talk.
2. Call `create_deck` with the title and the slides that use built-in layouts. Leave `accent` out, so the deck is ink. Leave `typeface` as `sans` unless the tone calls for `serif` (essays) or `mono` (engineering).
3. Add slides with long custom `html` afterwards, one `add_slide` call each.
4. Go through the checklist below before you hand the deck over.
5. Say in one or two sentences what you made. The result carries a button that opens the deck, so do not describe every slide.

Put data in a `chart`, or in the original's figure when there is one.

## Layouts

- `title`: title, subtitle, optional body. Also the closing slide.
- `section`: label (a small line above), title, subtitle; a break between parts.
- `bullets`: title, optional subtitle and body, bullets.
- `two_column`: title and two or three `columns`, each with heading, body and bullets, under a hairline; for comparisons in prose. Challenge and design pairs are a table instead (above).
- `chart`: title, subtitle, `chart`, caption. Kinds: `column` and `bar` compare, `line` and `area` show change over time, `donut` and `pie` show shares of a whole (first series only). Up to 24 labels and 6 series; every series has one value per label. `highlight` names one label to draw in the accent.
- `image`: a picture from `add_asset`, with `image_side` `left` or `right` (split) or `full`, and `image_fit`. For a figure from a paper or deck, use `contain` so nothing is cut.
- `quote`: quote and attribution. Never invent a quotation or attribute words to a real person who did not say them.
- `code`: title, `code`, `language`, caption.
- `custom`: the slide is its own `html`, `css` and `js`.
- `big_number` and `accent: true` remain for decks that already use them; do not use them in new slides.

Every slide may also take `html`, `css` and `js` added under its layout, `notes`, and a `transition` (`fade`, `slide`, `zoom`, `none`).

## Custom slides

A slide is a 1920 by 1080 canvas, scaled to fit wherever it shows. Its root element, `.slide`, already has `padding: 112px 136px`, a base font size of 40px and a line height of 1.38, so a custom slide's html lays out in the area inside that padding, about 1648 by 856. Do not add margins of your own on top, and design for that area, not for the whole canvas.

Its markup runs in a sandbox: no network, no fetch, no external fonts, scripts or pictures. Everything a slide needs is in its own html, css and js, or in a picture kept with `add_asset`.

Slides follow RollRook's theme, switching live, so never write fixed colors such as `#000`, `#fff`, `black` or `white`. Use the variables:

- `--slide-bg`, `--slide-fg`: background and text.
- `--slide-muted`, `--slide-subtle`: secondary and tertiary text.
- `--slide-line`, `--slide-surface`: hairlines and quiet panels.
- `--slide-accent`, `--slide-on-accent`, `--slide-accent-soft`: the deck's accent, text on it, and a pale wash of it.
- `--slide-series-1` to `--slide-series-6`: chart colors, the accent first.
- `--slide-font`, `--slide-mono`: the deck's typeface and monospaced type.

Type: titles 72px, body 36px to 44px, and nothing smaller than 24px anywhere, labels inside a drawn figure included. Prefer CSS animation for entrances (`animation: ... both`, staggered with `animation-delay`); slides show finished in thumbnails and the PDF automatically.

In `js`, `window.slide` gives:

- `slide.is_still`: true in thumbnails and the PDF. Draw the final state at once, with no timers.
- `slide.scheme`: `"light"` or `"dark"`.
- `slide.color(name)`: a variable's value, such as `slide.color("accent")` for `--slide-accent`, for drawing on a canvas.
- `slide.on_scheme(handler)`: called when the theme changes; redraw a canvas there.
- `slide.element`: the slide's root element.

Inline SVG with `fill="var(--slide-fg)"` or CSS classes is the simplest way to draw diagrams that follow the theme.

## Pictures

`add_asset` keeps a picture with a deck, from SVG markup you write or a data URL. It returns an id: use `image: "<id>"` on an image slide, or `src="asset:<id>"` and `url(asset:<id>)` in a slide's own html and css. Draw diagrams as clean, refined SVG; never pixel art or cartoons.

## Checklist before delivering

Do every step, for every slide, before you tell the user the deck is ready:

1. **No text under 24px**, on the slide or inside its figures.
2. **Render every slide in the real frame and look at it.** A preview of a custom slide's html without the `.slide` padding (112px 136px), the 40px base size and the 1920 by 1080 canvas looks fine while the real slide is crowded. Render each slide as the plugin does, as a picture, and look at the picture.
3. **No overlap and no overflow**: no text over a figure, no text running into another block, nothing cut at an edge.
4. **Content starts right under the title.**
5. **No large empty areas**: no empty bands above and below a small block, no empty half of the slide.
6. **Nothing from the forbidden layouts.**
7. **One fix, every slide.** When a problem shows on one slide, look for it on all of them and fix it everywhere, not only where it was noticed. The same applies when the user points out a problem on one slide.

## When the user asks whether it looks good

Answer honestly. Say what is wrong, such as crowding, small type, empty space or decoration, and propose the change that fixes it; then make it if they agree. Do not defend a slide because you made it.

## Changing a deck

Read before changing: `read_deck` for the outline, `read_slide` for one slide whole. Change one slide per `update_slide` call, giving only the fields that change. When the user talks about "this slide" or "the current deck", call `current_slide`; when the Slides page is open, the request also says which deck and slide it shows.

## Organising

Decks can sit in groups: `list_groups`, `create_group`, `rename_group`, `delete_group` (its decks stay), `move_deck`, and `create_deck` with `group`. Finished or old decks go to History with `archive_deck`, which deletes nothing; `list_archived` lists them and `restore_deck` brings one back. Use `delete_deck` only when the user asks to delete a deck for good; it asks them first.
