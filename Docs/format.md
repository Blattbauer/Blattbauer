# Worksheet format

A worksheet is one Markdown file (`.md`, UTF-8) in the teacher's repository. The format is plain Markdown with a few extensions, so a worksheet stays readable and diffable without Blattbauer. Everything Blattbauer does not understand is kept unchanged when it saves.

## Example

```markdown
---
title: Adding fractions
subject: Mathematics
grade: 6
difficulty: 2
topics:
  - Fractions
  - Addition
description: Practice with like denominators, before the test.
---

## Warm-up

Fractions with different denominators need a common denominator first.

:::task{points=2}
Add the fractions: $\frac{1}{2} + \frac{1}{3} =$ [[5/6]].
:::

:::task{points=1}
Which number is larger?

- [x] $0.5$
- [ ] $0.05$
:::
```

## Front matter

An optional YAML block at the top.

| Key | Meaning |
|---|---|
| `title` | Title of the worksheet, shown in the page header. |
| `subtitle` | Subheadline, shown below the title, for example `Mathematik · Zahlen · M 7`. |
| `color` | Background of the page header: `blue`, `green`, `red`, `orange`, `purple` or `gray`, with white text, and headings in the same color. Without it the header has no background and headings are blue. |
| `font` | Font of the worksheet: `andika`, with the letters as children learn to write them, or `playpen`, which looks handwritten. Without it the worksheet is set in Atkinson Hyperlegible Next. |
| `footer` | Text printed at the bottom of every page. `{page}` and `{pages}` become the page number and the number of pages, for example `Seite {page} / {pages}`. |
| `subject` | Subject, used to find worksheets. Not printed. |
| `grade` | The grade (school level) the worksheet is meant for, a number from 1 to 13. Not printed. |
| `difficulty` | `1` easy, `2` medium or `3` hard. Not printed. |
| `topics` | A list of topics, used to find worksheets. Not printed. |
| `description` | A short note on what the worksheet is for. Not printed. |

All keys are optional. Blattbauer leaves out empty ones, and keeps other keys and values it cannot show (for example a grade range typed by hand) as they are.

## Folders

Worksheets can be kept in folders of the repository, for example `Mathematics/Grade 6/adding-fractions.md`. Folders are a free grouping for the teacher; grade, difficulty and topics belong in the front matter, so a worksheet is found by them wherever it is kept. Files and folders whose names start with `.`, and files named `README.md`, are not worksheets.

## Blocks

| Element | Syntax | Notes |
|---|---|---|
| Heading | `## Text` | Structures the worksheet into sections. |
| Information text | A paragraph | Text for the students that is not a task. |
| Task | `:::task{points=2 label=P}` ... `:::` | Numbered automatically. `points` is optional and defaults to 0, which shows no points. A task with points shows a blank for the score, then `/ 2` and the `label`, for example `___ / 2 P`. A `label` with spaces is quoted, `label="von 2 P"`. Contains paragraphs, multiple choice lists, subtasks, bullet lists, timelines, matching pairs, sticky notes, writing space, tables, QR codes, images and columns of these. |
| Multiple choice | `- [x] Right` / `- [ ] Wrong` | A task list. `[x]` marks a correct answer. Inside a task it belongs to the task; on its own or in styled text it has no task number. |
| Subtasks | `1. First` / `2. Second` | A numbered list inside a task, lettered a), b), c) on the worksheet. Each subtask is one line of text, formulas and gaps, optionally followed by a multiple choice indented below it, for example `1. Length of a pencil` / `   - [x] 15 cm`. Inside `:::subtasks{columns=3}` ... `:::` the subtasks stand side by side in 2 to 4 columns. Other numbered lists, for example ones that start at another number or have more than one paragraph in an item, are kept as they are. |
| Bullet list | `- First` / `- Second` | A plain list, inside a task or on its own. Each item is one line of text, formulas and gaps. A list right after another list of dashes, such as a multiple choice, is written with `*`, so the two stay apart. Lists with nested lists or more than one paragraph in an item are kept as they are. |
| Timeline | `:::timeline{color=purple}` / `- **08:00** Start` / `:::` | Entries with a date or time on the left, joined by a line with a circle for each entry. The bold text at the start of an entry is its date or time, the rest is its text; both hold text, formulas and gaps. An entry without a date or time is written without the bold part, or with `**&nbsp;**` when its text starts in bold. `color` is `blue` (default), `green`, `red`, `orange`, `purple` or `gray`. Timelines with other content are kept as they are. |
| Matching pairs | `:::match{order=3,1,2}` / `- $3a+2a$ → $5a$` / `:::` | Boxes on the left and the right, each with a dot, that students join with lines. Each item is a pair as it belongs together, its left box, `→` and its right box; the first `→` outside a formula parts them. Boxes hold text, formulas, gaps and images, written as in a table cell, for example `- ![Dog](/images/dog-1a2b3c4d.png){height=2} → dog`. `order` gives the pairs whose right boxes stand from the top down, so `order=3,1,2` puts the right box of the third pair first; without it the right boxes stand as written. The solution sheet draws the lines. Pairs with other content are kept as they are. |
| Sticky note | `:::note{color=pink align=right}` ... `:::` | A hint on a slightly tilted paper note. Holds paragraphs with text, formulas and gaps. `color` is `yellow` (default), `pink`, `green` or `blue`; `align` is `center` or `right`, left when left out. Notes with other content are kept as they are. |
| Point summary | `:::score{pass=60%}` / `Du hast :field von :total Punkten (bestanden bei :pass).` / `:::` | A box that adds up the points of the tasks before it, back to the previous summary. Its text is written like any paragraph, with places Blattbauer fills in or draws: `:total` is the sum of the points, `:pass` the points needed to pass, `:field` a box to write in, `:field{fill}` a box to the end of the line, and the answer circle `:circle[]` works in it as in any text. Right before a letter they are written with `{}`, for example `:total{}P`. `pass` is a share of the total, rounded up, such as `50%` (default), or a number of points. `background` is left out for the color of the page header, or `none`, `gray`, `yellow`, `blue`, `green` or `pink`. `align` is `center` or `right`, left when left out, and `size=small` sets the summary in smaller text, for example `:::score{align=right size=small}`. Not inside tasks. Summaries with other content are kept as they are. |
| Writing lines | `::lines{rows=3}` | Ruled lines 9 mm apart for the students to write on. `rows` is 1 to 40 and defaults to 3. |
| Grid | `::grid{rows=8}` | Squared paper with 5 mm squares, `rows` squares high. |
| Millimetre paper | `::mm{rows=6}` | Millimetre paper with lines every 1, 5 and 10 mm, `rows` cm high. |
| Empty space | `::space{rows=4}` | Blank space, for example for a drawing, as high as `rows` writing lines. |
| Table | `\| a \| b \|` / `\| --- \| --- \|` / `\| 1 \| 2 \|` | A GFM table. The first row is the header and is highlighted; inside `:::table{header=none}` ... `:::` it looks like the other rows. Cells hold text, formulas, gaps and images; a `\|` in a cell is written as `\\|`. An image in a cell is written like an image block, `![Dog](/images/dog-1a2b3c4d.png){height=2}`, and stands in the text; without a `height` it is as wide as the cell allows. A cell can also hold a figure below its text: the cell ends with `:figure[1]`, and the figure follows the table inside its container as `:::figure{id=1}` ... `:::`, so the table is written as `::::table` ... `::::`. Figures are numbered in the order of their cells, and each one belongs to exactly one cell. Tables with column alignment are kept as they are. |
| QR code | `::qr{url="https://example.org" size=small}` | A QR code that opens the link, for example to a video. `size` is `small` (2 cm), `medium` (3 cm, default) or `large` (4.5 cm). The optional `caption` is plain text shown with the code, for example `caption="Link 1: Video"`. With `link`, the link itself is shown under the caption. `placement` is `below` (default) or `right`; on the right, the caption moves below the code when the column is too narrow. `"`, `&` and line breaks in the link and the caption are written as `&quot;`, `&amp;` and `&#10;`. |
| Image | `![Description](/images/lever-1a2b3c4d.png){height=4 align=center}` | An image alone in its paragraph. Blattbauer stores added images in the `images` folder at the root of the repository and links them from the root, so the link stays right when a worksheet moves to another folder. `height` is 1 to 25 cm in steps of 0.5, and the width follows the picture. Without a height, `width` is 10 to 100 percent of the line and defaults to 100. `align` is `center` or `right`, left otherwise. Other images are kept as they are. |
| Styled text | `:::block{border=line background=yellow}` ... `:::` | Headings, paragraphs, tables, images, writing space and multiple choice with a border or background, for example an info box. Outside of columns and tasks it also holds columns of these blocks, for example two explanations side by side. |
| Columns | `::::columns` / `:::column` ... `:::` / `:::column` ... `:::` / `::::` | Places its columns side by side, up to 4, and the blocks of each column below each other. Columns cannot be nested. Inside a task, a column holds only blocks a task can hold, for example subtasks and writing space beside an image, and the task's points stay right of the columns. Inside styled text, a column holds only blocks styled text can hold; styled text with other columns is kept as it is. Columns without `:::column`, which hold one block for each column, are read too and written with a `:::column` around each block. |

A container uses one colon more than the containers inside it, so a task inside columns is `:::task`, the column around it `::::column` and the columns around that `:::::columns`.

### Block style

Tasks and styled text take the optional attributes `border`, `background`, `pattern`, `icon` and `align`, for example `:::task{points=2 border=dashed background=blue pattern=stripes}` or `:::block{border=bubble icon=idea}`. Centered or right-aligned text is a block with only an alignment, `:::block{align=center}`. Inside a task, such a block is the only styled text a task holds, so a single line, for example a formula, can be centered without the rest of the task; other styled text inside a task is kept as it is.

| Attribute | Values |
|---|---|
| `border` | `line`, `dashed`, `bold`, `bubble` for a speech bubble with a tail at the bottom left |
| `background` | `gray`, `yellow`, `blue`, `green`, `pink` |
| `pattern` | `stripes`, `dots`, `grid`, drawn over the background |
| `icon` | `idea`, `question`, `warning`, shown at the top left of styled text; tasks show their number there instead |
| `align` | `center`, `right`; text is left-aligned otherwise |

Backgrounds, patterns and icons are printed even when the browser leaves out background graphics.

## Inline elements

| Element | Syntax | Notes |
|---|---|---|
| Bold, italic | `**bold**`, `*italic*` | |
| Underline | `:u[text]` | |
| Highlight | `:mark[text]` | A marker-pen background. |
| Color | `:color[text]{c=red}` | `black`, `red`, `blue`, `green`, `orange` or `purple`. `black` sets text in a heading back to black, which otherwise takes the header color. |
| Size | `:small[text]`, `:large[text]` | |
| Formula | `$\frac{1}{2}$` | LaTeX, rendered with KaTeX. |
| Gap | `[[answer]]` | A blank on the worksheet, filled with the answer on the solution sheet. Formulas in the answer stand between `$` signs, for example `[[$\frac{5}{6}$]]`. `[[answer]]{width=4}` gives the blank a fixed width of 1 to 18 cm in steps of 0.5, so it does not give away the length of the answer. `[[answer]]{noline}` leaves out the line, for example in a speech bubble, also together with a width as `{width=4 noline}`. |
| Gap without an answer | `:line[]` | A line to write on from where it stands to the end of the line, for example `Name: :line[]` or alone in a table cell, with nothing on the solution sheet. `:line[]{width=4}` gives it a fixed width of 1 to 18 cm in steps of 0.5 instead, for example in a timeline, and `noline` leaves out the line as for a gap. Such gaps with other attributes are kept as they are. |
| Answer circle | `:circle[]` | An empty circle to tick, for example in a table for a self-assessment. `:circle[]{correct}` is a correct answer and is ticked on the solution sheet. Clicking the circle in the editor ticks it or removes the tick. |

Styles can be combined. Blattbauer writes them from the outside in as color, size, highlight, underline, then bold and italic, for example `:color[:u[**important**]]{c=red}`. A `{` in text is written as `\{`, so it is not read as the attributes of a style before it.

## Solutions

There is no separate solution file. The solution sheet is the same worksheet rendered with the answers shown: gaps are filled and correct multiple choice answers and answer circles are ticked.

## Planned

Selection tables, lines and arrows. They will be added to this format before Blattbauer supports them.
