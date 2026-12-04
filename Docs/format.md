# Worksheet format

A worksheet is one Markdown file (`.md`, UTF-8) in the teacher's repository. The format is plain Markdown with a few extensions, so a worksheet stays readable and diffable without Heftrand. Everything Heftrand does not understand is kept unchanged when it saves.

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
| `subject` | Subject, shown below the title. |
| `grade` | The grade (school level) the worksheet is meant for, a number from 1 to 13. Not printed. |
| `difficulty` | `1` easy, `2` medium or `3` hard. Not printed. |
| `topics` | A list of topics, used to find worksheets. Not printed. |
| `description` | A short note on what the worksheet is for. Not printed. |

All keys are optional. Heftrand leaves out empty ones, and keeps other keys and values it cannot show (for example a grade range typed by hand) as they are.

## Folders

Worksheets can be kept in folders of the repository, for example `Mathematics/Grade 6/adding-fractions.md`. Folders are a free grouping for the teacher; grade, difficulty and topics belong in the front matter, so a worksheet is found by them wherever it is kept. Files and folders whose names start with `.`, and files named `README.md`, are not worksheets.

## Blocks

| Element | Syntax | Notes |
|---|---|---|
| Heading | `## Text` | Structures the worksheet into sections. |
| Information text | A paragraph | Text for the students that is not a task. |
| Task | `:::task{points=2}` ... `:::` | Numbered automatically. `points` is optional and defaults to 0. Contains paragraphs and multiple choice lists. |
| Multiple choice | `- [x] Right` / `- [ ] Wrong` | A task list inside a task. `[x]` marks a correct answer. |

## Inline elements

| Element | Syntax | Notes |
|---|---|---|
| Bold, italic | `**bold**`, `*italic*` | |
| Formula | `$\frac{1}{2}$` | LaTeX, rendered with KaTeX. |
| Gap | `[[answer]]` | A blank on the worksheet, filled with the answer on the solution sheet. |

## Solutions

There is no separate solution file. The solution sheet is the same worksheet rendered with the answers shown: gaps are filled and correct multiple choice answers are ticked.

## Planned

Tables, selection tables, images, QR codes, matching pairs, lines and grids, lines and arrows. They will be added to this format before Heftrand supports them.
