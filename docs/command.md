# The command line

`fulato` does the work of the studio without the editor: for scripts, for a table with fifty names, or for an AI app that works in a terminal. It stands in the folder of the studio.

Windows: `.\fulato` in PowerShell, `fulato` in the old command prompt. macOS and Linux: `./fulato`.

```
fulato                       start the studio
fulato start                 start it and open it in the browser
fulato list                  projects and scenes, with their ids
fulato preview  WHAT         open it and look at it
fulato lint     WHAT         find mistakes
fulato render   WHAT         make the film
fulato batch    WHAT         make one film for every row of a table
fulato review   PROJECT      one file with the draft, for notes and an OK from somebody else
fulato pack     install FILE|ADDRESS    looks, LUTs, text designs, effects and scenes from other people
fulato update                look for a new version and install it
```

WHAT is the id or the name of a project or a scene, or a folder on your computer with an `index.html` or a `scene.tsx`. A folder needs no project and is never changed. These commands only read projects, so they can run while the editor is open.

## Preview

`fulato preview my-scene` plays the folder in your browser. Change a file in your own code editor and the picture follows in under a second, at the same moment of the film. A mistake in the code is told in the terminal, and the last good picture stays. For a project, `preview` opens the editor. `--port` picks the port, `--no-open` only prints the address.

## Lint

```
$ fulato lint my-scene
my-scene/index.html:5: error missing-file: There is no file “assets/logo.png”. Bring the file into the scene with media, or correct the name.
my-scene/index.html:16: error missing-id: Nothing in this scene has the id “two”. Correct the name, or give the element this id.
2 errors, 0 warnings, 0 notes
```

It finds missing files, fonts and ids, ids used twice, errors in the code, text outside the safe area, over a face or too small to read, black and frozen pictures, and videos that are slow to jump in. For a project the place is a time in the film. The same check is in the editor: **Check the scene** beside the clip, and **Production, Quality Check** for the film.

- `--quick` reads only the code and draws nothing.
- `--json` answers as JSON.
- `--strict` also counts warnings as a failure. The command ends with 0 when all is well, with 1 when it found an error.

## Render

```
fulato render "My film" -q delivery -o out.mp4
```

The end of the file name says the format: `.mp4`, `.mov` (ProRes), `.webm`, or only the sound as `.wav`, `.mp3`, `.flac`, `.m4a`. Without `-o` the film lands in the folder you are in. A file that is there stays, and the new one gets `-v2`; `--force` replaces it.

| Option | What it does |
| --- | --- |
| `-q draft`, `looks`, `delivery` | fast, good (the usual one), best |
| `--size 1080` | the shorter side in pixels |
| `--aspect 9:16` | another shape, for a project |
| `--fps`, `--start`, `--end` | frame rate, and a part of the film |
| `--codec hevc` | smaller files |
| `--no-gpu` | without the graphics card |
| `--json` | the answer as JSON |

If you set the studio to ask before every final export, that holds here too. A draft is always possible.

## Batch

One row of a CSV or JSON file is one film.

```
fulato batch "Name tag" --data people.csv --out-dir films
```

```csv
file,name,job
anna,Anna Lee,Editor
omar,Omar Faruk,Camera
```

The column `file` names the film; without it `name` or the number of the row does. Every other column has to have a place in the film:

- **In a scene:** the name of a value of the scene (`job`), the words as they are now (a column called `Hello` replaces “Hello”), a color as it is now (`#ff8844`), or `{{job}}` written anywhere in the code.
- **In a project:** `{{city}}` in a title, or the words of a title as they are now.
- **Other clips in a project:** `clip 1` with a file, a name in Media or an id puts that in the place of the first clip. It keeps the length of the place, or takes `clip 1 length`: seconds, or `all`. Titles and sounds after it move along.

In JSON, use a list of rows: `[{"file": "anna", "name": "Anna Lee"}]`. When a column has no place, nothing is made and the command says what the film does take. `--jobs` says how many films are made at the same time (3). All options of `render` work here too, and `--format webm` picks the format.

## Packs

```
fulato pack install warm-looks.fulato-pack.zip
fulato pack install github.com/someone/their-looks
fulato pack list
fulato pack remove "Warm looks"
```

A pack is a file on your computer or an address: a repository on GitHub, a folder or a file in it, or a link to the file itself. What is in it stands in the editor under **Creator > Add-on Packs**. More in the [guide to packs](packs.md).

## Update

`fulato update` looks for a new release, says what is new and installs it. `--check` only looks, `--back` goes back to the version before.
