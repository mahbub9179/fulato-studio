# The 48 tools

What an AI app can do in Fulato Studio. You never need to type these names. Ask in your own words, and the AI chooses.

### Start

| Tool | What it does |
| --- | --- |
| `guide` | How to edit here, and how a good film of each kind is made |
| `options` | Looks up names: transitions, effects, designs, voices, music, sounds, and the films exported so far |
| `list_projects` | Your projects, newest first |
| `create_project` | A new project, with files placed one after another |
| `get_project` | The timeline with every clip, text, sound and marker, your notes, and what you have selected. `detail: code` gives the whole film as one file |

### Look and listen

| Tool | What it does |
| --- | --- |
| `list_media` | The files in Media |
| `import_media` | Adds files from this computer. They stay where they are |
| `view_media` | Frames of a file, to see what is in it |
| `transcript` | What is said, with times |
| `measure_media` | Cuts, movement, brightness, color, faces and sound of a video, or how alike two videos move |
| `match_color` | Gives clips the brightness, contrast, warmth and color strength of a reference picture or video. The reference is a file of Media or lies in a folder of My Libraries |
| `save_look` | Keeps the color grade of a clip with a name. `edit_project` then takes that name as `grade`, in every project |
| `find_beats` | Tempo and beats of a music file |

### Edit

| Tool | What it does |
| --- | --- |
| `plan_film` | A film as a storyboard: for every scene its length, picture, headline, spoken words and camera move. You see and change it in the editor (Production > Storyboard). With `build` it becomes a timeline with voice, pictures, titles, captions and music |
| `edit_project` | Clips, texts, sounds, overlays, splits, speed, color, effects, keyframes, transitions, camera moves. Also `cut_to_beats` (cuts on the beat of the music), `compound` (several items as one clip), `break_apart` and `track` (name, order, solo, mute, hide and lock of a whole track) and `code` (exact changes in the film as a file) |
| `remove_silence` | Cuts the pauses between words |
| `add_captions` | Listens to the film and writes captions on it |
| `keep_subject_in_frame` | Another shape for the film (`aspect`), with the person kept in the picture: the frame follows softly and starts afresh at every cut. `ids` for some clips only, `follow: false` for a frame that stands still |
| `make_thumbnail` | A finished thumbnail: the best moment, light on the face, the person cut out if you like, and a few big designed words that never cover the face |
| `follow` | A label, arrow, blur or sticker that moves with a face or a thing |
| `cut_cameras` | Lines up several cameras by their sound and cuts to whoever speaks |
| `edit_media` | A new file from an old one: stabilize, reverse, freeze, slow motion, cut out (`only_main` keeps just the main person), sharpen, separate the voice and more |
| `undo` | Takes back the AI's last change |

### Voice, music and sound

| Tool | What it does |
| --- | --- |
| `make_voice` | A voice-over from text. The voices of the studio are free and on your computer; voices of your own ElevenLabs or OpenAI account only when you allow it in Preferences > Voice Services |
| `dub_captions` | A new voice in another language, at the times of the captions |
| `make_music` | An original track in one of 14 moods |
| `make_sound` | A sound effect |

### Free media

| Tool | What it does |
| --- | --- |
| `find_local_media` | Searches My Libraries: the folders with memes, sounds, music, B-roll and brand files that you set up once for all projects |
| `find_free_media` | Searches open libraries for music, sounds, pictures and videos that may be used in any film |
| `get_free_media` | Downloads what was found, and keeps the license and the maker's name |

### Video from code

| Tool | What it does |
| --- | --- |
| `scene_guide` | How to write a scene, by topic |
| `find_blocks` | Searches the ready motion graphics |
| `list_scenes` | The scenes made so far |
| `make_scene` | A new scene from code, from ready graphics, or both |
| `edit_scene` | Changes the code of a scene (by text, by line numbers or with a patch), only some of its words, colors and numbers, or brings an earlier version back. Answers with the difference |
| `read_scene` | The files of a scene, and its fields: every word, color, number and picture that can be changed. Also some lines of a file, a search in all files, and the earlier versions |
| `scene_layers` | Shows what lies inside a scene as a tree: every text, picture, shape and group with its time, its place and the line of its code. Hides parts and shows them again |
| `view_scene` | Frames of a scene before it is in the film |
| `place_scene` | Renders the scene and puts it on the timeline |
| `make_versions` | One scene several times, for example for each name or language, with other words, colors, pictures or lengths |
| `capture_website` | The colors, fonts, words and pictures of a web page, to make a film about it |

### Work with you

| Tool | What it does |
| --- | --- |
| `show_to_user` | Opens the project, or the finished film, for you |
| `read_notes` | Reads the notes you wrote on the film |
| `answer_note` | Ticks a note off, with a short answer |

### Check and finish

| Tool | What it does |
| --- | --- |
| `view_project` | Real frames of the edited film |
| `check_film` | Looks for text over faces, words outside the picture, cuts inside a word, black pictures, captions that are too fast |
| `export_video` | Renders the film and checks the file: black or frozen pictures, captions that are cut off and sound that is too loud, each with its time |
| `wait_for` | Waits for a longer job |

The tools can't delete or overwrite your original files. See [Safety](../README.md#safety) and [Privacy](privacy.md).
