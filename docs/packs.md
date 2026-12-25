# Packs

A pack brings looks, LUTs, text designs, effects and motion scenes from other people into the studio, or gives yours to them.

## Get one

In the editor: **Creator > Add-on Packs**. Press **Import Pack**, drop a file on the window, or paste an address and press **Get It**. In a terminal:

```
fulato pack install warm-looks.fulato-pack.zip
fulato pack install github.com/someone/their-looks
```

| You can give | For example |
| --- | --- |
| A pack | `warm-looks.fulato-pack.zip` |
| One single file | `late-sun.fulato-look.json`, `film.cube`, `loud.fulato-text.json`, `glow.glsl` |
| A repository on GitHub | `github.com/someone/their-looks` |
| A folder or a file in a repository | `github.com/someone/things/tree/main/looks` |
| A link to a file | `https://example.com/warm-looks.fulato-pack.zip` |

Every item then has a button: use the look or the LUT on the chosen clip, put the text design or the scene on the timeline. A pack from an address can be loaded again when its maker changed it, and the version before is kept.

## Is that safe?

Installing a pack runs nothing. Looks, LUTs and text designs are only data. An effect draws on the graphics card. A motion scene is a web page with code, so it is held more tightly: it sees only its own files, not your projects or the studio, and it can load libraries and fonts only from a short list of well-known places. Still, take scenes only from people you trust, as with any code.

## Make one

**In the editor:** Creator > Add-on Packs > **Make a Pack**. Choose what goes in, give it a name, and the file is saved with your exports.

**By hand:** put the files in a folder or a repository. No list is needed; the studio finds things by their names:

```
their-looks/
  looks/late-sun.fulato-look.json     a color grade, saved on the Color page under Looks
  luts/film.cube                      a LUT
  titles/loud.fulato-text.json        a text design
  effects/glow.glsl                   an effect for the graphics card
  scenes/opener/scene.tsx             a motion scene in React
  scenes/lower-third/index.html       a motion scene in HTML
```

A text design is a small JSON file. The style takes the same names as `edit_project`:

```json
{ "fulato_text": 1, "name": "Loud", "style": { "size": 160, "color": "#ff8800", "font": "bold" } }
```

To give the pack a name, an author and names for its items, add a `pack.json`:

```json
{
  "name": "Warm looks", "by": "Your name", "version": "1.0", "about": "Late light for calm films.",
  "items": [
    { "type": "look", "name": "Late sun", "file": "looks/late-sun.fulato-look.json" },
    { "type": "lut", "name": "Film", "file": "luts/film.cube" },
    { "type": "scene", "name": "Opener", "folder": "scenes/opener", "seconds": 4, "aspect": "16:9" },
    { "type": "scene", "name": "Name tag", "folder": "scenes/lower-third", "see_through": true }
  ]
}
```

A pack may have 200 items and 200 MB. How to write a scene is in [Video from code](scenes.md).

Give only what is yours to give. A LUT or a font that you bought usually may not be passed on.
