"""What an AI app can do in Fulato Studio: its tools, their descriptions and what they answer."""
from __future__ import annotations

import base64
import difflib
import hashlib
import io
import json
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from . import ai_edit, ai_more, beatcut, connect, film_code, free_media, libraries, looks, music_gen, recipes, review, safety, scene_batch, scene_code, scene_link, scenes, studio, studio_ai, studio_kit, work
from .accounts import Problem
from .studio_text import NAMED_FONTS

UID, ADMIN = "owner", True
KNOWN = (Problem, studio.Problem, ValueError)  # their text is meant to be read; anything else is a fault of ours
NO_WINDOW = studio.NO_WINDOW
WAIT = 45.0  # seconds a call may take before it answers with a job number instead (many AI apps give up after 60)
ORIGIN = ["http://localhost:8770"]  # this copy's address, set when the server starts
_lock = threading.RLock()

GUIDE = """Fulato Studio is a video editor that runs on this computer. You edit by calling its tools; the person watches the timeline change live at the link that show_to_user gives.

How to work:
1. list_projects or create_project. import_media adds the person's files (absolute paths). Never invent a file.
2. Look before cutting: view_media shows frames of a file, transcript gives what is said with times.
3. edit_project takes a list of steps and applies them together as one change with one Undo. Read the answer: it holds the new timeline with ids and times.
4. Check your own work with view_project: it shows real frames of the edited film. Fix what is cut off, covered or unreadable, then look again.
5. show_to_user early, so the person can follow. Before you say it is done, run check_film and fix what it finds: covered faces, cut words, text that runs out of the picture.
6. Then let the person look. They write notes at a moment of the film, in the editor: read_notes gives them, answer_note ticks them off. After show_to_user, read_notes with wait: 40 hears them at once.
7. export_video once the person is happy or has asked for the finished file. It checks the file it made and never writes over an older one.

Good to know:
- All times are seconds on the timeline. In and out of a clip are seconds in its own file.
- The main track has no gaps: clips play one after another. Titles, sounds and overlays are placed freely by start.
- cut takes a stretch out of everything and closes the gap. Give several ranges in one step; they all use the times from before the step.
- Position x and y go from 0 to 1 (0.5 is the middle). Vertical video: keep text between y 0.12 and 0.8, away from the edges.
- Text size is in pixels of the project (1080 wide): titles 80 to 130, captions 60 to 84.
- Names of effects, filters, transitions and animations come from the options tool. Use few of them, and the same transition throughout.
- The person's own memes, sounds, music, B-roll and brand files: find_local_media, before the internet.
- Free music, sounds, pictures and videos: find_free_media, then get_free_media. Tell the person whom to name in the description.
- While you work, the person's page is locked, so finish what you start: show_to_user or read_notes opens it for them.
- Real footage is cut, captioned, colored and mixed with edit_project. Everything drawn (motion graphics, explainers, launch films, charts, maps, 3D, kinetic text) is a scene written as code: read scene_guide first. One film can hold both.
- From a topic or a script to a first film: plan_film, scene by scene. Its cover: make_thumbnail. Cuts on the music: the step cut_to_beats; find_beats gives the times.
- make_voice speaks English, Spanish, French, Italian, Portuguese, Hindi and Bengali; voice auto finds the language by itself.
- Music under speech: duck 12 to 15 lowers it by that many decibels while someone talks.
- The person's own files are never changed or deleted. Exports are new files."""

_S = {"type": "string"}
_N = {"type": "number"}
_P = {"type": "string", "description": "Project id from list_projects or create_project"}


def _tool(name: str, title: str, text: str, props: dict, need: tuple = (), read: bool = False):
    return {"name": name, "title": title, "description": text, "inputSchema": {"type": "object", "properties": props, "required": list(need), "additionalProperties": False},
            "annotations": {"title": title, "readOnlyHint": read, "destructiveHint": False, "openWorldHint": False}}


STEPS = """Steps, applied in order. Each is an object with "op":
- add_clip {media, in?, out?, duration? (pictures), at? | index?, ...clip values}: on the main track, at the end when no place is given
- add_text {text, start, duration, x, y, design, big_word, accent}: the good-looking way to put words on a film, in any language. A design brings its own letters, shapes and movement and makes the big_word larger and colorful (options text_designs lists them: power, brush, slab, blast, sticker, stack, circle, glass, cinema, neon, and cap-pop, cap-pill, cap-fill, cap-big and others for captions). Keep a title to 2 to 6 words. size 110 to 150 for titles on a phone film, 70 to 85 for captions. Plain text without a design looks unfinished: use one, or design your own look with css or a scene
- add_text {text, start, duration, x, y, size, color, bg, font (sans, bold, serif, mono, one that comes with the studio: Baloo Da 2, Galada, Inter, Noto Sans Bengali, Noto Serif Bengali, or an installed font), anim, animation_out, loop, text_effect, highlight, style?, css?}. css is a style you design yourself, in place of text_effect: {"color": "#fff", "background": "linear-gradient(...)", "background-clip": "text", "text-shadow": "0 .04em .2em #000a", "letter-spacing": "-.02em"}, sizes in em, $c is the text color
- add_audio {media, start, in?, out?, volume, fade_in, fade_out, duck}: without out it ends with the last clip, so add clips first
- add_overlay {media, start, duration, x, y, width (share of the frame), opacity, round, anim}: picture-in-picture, logo. For B-roll over the whole frame give fill: true instead of x, y and width
- add_adjustment {start, duration, b brightness 0-2, c contrast 0-2, s saturation 0-3, h hue, w warmth 0-1, g gray 0-1, bl blur 0-40}
- add_marker {t, name, note?}
- split {at, ids?}   - cut {start, end} or {ranges: [[start, end], ...]}
- delete {ids, ripple? (default true)}   - move {id, start, track?} or {id, index} (clips)
- set {ids: [...] | "clips" | "captions", ...values, more?: {...}}: more takes every other setting there is (masks, green screen, blend modes, easing, channel strips, voices): options kind=settings lists them
- effect {ids: [...] | "clips" | "film", nodes: [{name, values, keyframes: {value: [[seconds, number], ...]}, mix, blend, windows}]}: a chain of real effects (glow, light, particles, film looks, 3D, keyers, your own shader), more than 100: options kind=nodes. nodes: [] takes them off
- transition {ids: [...] | "all", kind, duration}: the id is the clip that comes in
- camera_move {start, duration (0.5), from_scale? (as it is), to_scale (1.25), x, y, hold (1), return_duration (0.4), ease}: the camera pushes in on the point x, y (0 to 1, the middle is 0.5, 0.5), stays for hold seconds and comes back. return_duration 0: it stays there. duration 0: a hard punch-in from one frame to the next. ease: expo.out (fast, then settles), power3.out, back.out (swings a little past), cubic (soft at both ends), smooth, linear. For a slow drift give a long duration, to_scale 1.08, ease linear, return_duration 0. Aim x, y at the face or the thing that is spoken about
- zoom {at, duration, to (1.25), x, y}: the short form of it, there and back within duration
- cut_to_beats {media? (the music on the timeline; without it the longest sound), every? (1, 2, 4 or 8 beats, 1), punch? (0 to 0.2, 0)}: moves every cut, and the middle of every transition, onto the beat of the music, inside what each file has. Titles, captions and sounds go along with their clip. punch 0.05 lets each clip start a little closer and settle, for a lively film
- compound {ids, name?}: clips that sit next to each other, with the texts, sounds and overlays over them that you name too, become one clip: a finished video that can be moved, sped up and graded as one. What sticks out on either side is split off and stays. It is rendered first, so it takes a moment
- break_apart {id}: a compound clip becomes what it was made of again
- code {edits: [{old, new, all?} or {lines: [first, last], new} or {after: line, new}], or patch, or text}: the film as a file, as get_project detail=code shows it. Best for many equal changes, for keyframes, and for a whole timeline at once. A list that is left out stays; an item without id is new; a key that is left out has its normal value
- track {track: "T1", "O2", "A1", "V" or its name; name?, mute?, hide?, lock?, solo? (true: only this one is shown or heard), to? (its new place, 1 is the lowest picture track or the first sound track)}
- clear_captions {}   - project {name?, aspect? (9:16, 16:9, 1:1, 4:5), background?, loudness? (LUFS, -14 for social)}
Tracks: every text, sound and overlay sits on a named track, as many as you need (up to 1000 of each kind). They are named for you (Captions, Titles, Music, Sounds, Overlays); give track: "Memes", "Scoreboard", "Voice" to sort things onto tracks of your own, so that the person can hide, mute, lock or move each kind at once.
Clip values: speed 0.25-4, volume 0-2, fit (cover, contain, fill), fadeIn, fadeOut, motion (zoom-in, zoom-out, pan-left, pan-right), filter + filter_amount, grade + grade_amount, adjust {""" + ai_edit.ranges("adjust") + """}, details {""" + ai_edit.ranges("details", "vignette", "grain") + """}, blur {""" + ai_edit.ranges("blur") + """}, effects [{name, amount}], animation {in, out, loop}, transform {scale, x, y, rotate, opacity, flip_h, crop {l, r, t, b}}, keyframes {scale: [[t, value], ...], x, y, rotate, opacity}, denoise.
Texts and overlays take keyframes too: {scale: [[t, factor], ...], x, y, rotate, opacity}, t in seconds after the item starts. There x and y are how far it is from its own place, as a share of the picture (0.1 is a tenth), and scale 1 is its own size. Four more numbers after the value are the easing to the next keyframe (cubic Bezier), one -1 holds the value."""

_SC = {"type": "string", "description": "Scene id from make_scene or list_scenes"}
_SCENE = {"files": {"type": "object", "additionalProperties": _S, "description": "File name to its whole text: index.html, compositions/name.html, assets/data.json"},
          "blocks": {"type": "array", "items": _S, "description": "Names from find_blocks. A new scene without files shows them one after another; else the answer gives the code that puts each into index.html"},
          "values": {"type": "object", "description": "Values of the blocks: {block name: {value id: ...}}, or {value id: ...} when there is one block"},
          "media": {"type": "array", "items": _S, "description": "Media ids or names to copy into the scene's assets"}, "site": {"type": "string", "description": "Id from capture_website: its pictures come into assets/site"}}

TOOLS = [
    _tool("guide", "Read the guide", "How to edit video with Fulato Studio, and how a good film of each kind is made. Read it before the first edit, with the kind of film you are making.",
          {"film": {"type": "string", "enum": list(recipes.FILMS)}}, read=True),
    _tool("options", "Look up names", "Names you can use: transitions, effects, filters, grades, text effects, animations, caption styles, voices, music moods and sound effects. exports: the films made so far, with their files. Give a search word to shorten the list.",
          {"kind": {"type": "string", "enum": ["transitions", "effects", "filters", "grades", "text_designs", "text_effects", "animations", "caption_styles", "voices", "music", "sounds", "fonts", "nodes", "settings", "exports"]}, "search": _S}, ("kind",), True),
    _tool("list_projects", "List projects", "The video projects on this computer, newest first.", {}, read=True),
    _tool("create_project", "Create a project", "Start a new video project, with files from Media placed one after another if given.",
          {"name": _S, "aspect": {"type": "string", "enum": list(studio.SIZES), "description": "9:16 for Reels, Shorts and TikTok; 16:9 for YouTube"},
           "media": {"type": "array", "items": _S, "description": "Media ids or file names, in order"}}, ("name", "aspect")),
    _tool("get_project", "Read a project", "The timeline: every clip, text, sound, overlay and marker with its id and time. Also the person's open notes, and what they have in front of them (playhead and chosen items), so you know what “this one” means.",
          {"project": _P, "detail": {"type": "string", "enum": ["short", "full", "code"], "description": "full also lists every caption and keyframe. code is the whole film as one file (film.json) with line numbers, to change with the step code of edit_project"},
           "search": {"type": "string", "description": "With detail code: only the lines with this text"}, "lines": {"type": "array", "items": {"type": "integer"}, "minItems": 1, "maxItems": 2, "description": "With detail code: [first, last]"}}, ("project",), True),
    _tool("list_media", "List media", "Files already in Media: id, name, kind, length and size.", {"search": _S}, read=True),
    _tool("import_media", "Import files", "Add video, sound or picture files from this computer to Media. The files stay where they are and are never changed.",
          {"paths": {"type": "array", "items": _S, "description": "Absolute paths of files, or a folder to take all its media from"}}, ("paths",)),
    _tool("view_media", "Look at a file", "Frames of one media file as pictures, so you can see what is in it and where.",
          {"media": _S, "times": {"type": "array", "items": _N, "description": "Seconds in the file. Without it: frames spread over the whole file"}, "count": {"type": "integer", "minimum": 1, "maximum": 16}}, ("media",), True),
    _tool("transcript", "Read what is said", "Speech to text with times, made on this computer. For a project the times are on its timeline; for a media file they are in the file.",
          {"project": _P, "media": _S, "language": {"type": "string", "description": "auto, or a code: en, bn, hi, ar, ur"}, "words": {"type": "boolean", "description": "Every word with its own time, for exact cuts"}}, (), True),
    _tool("edit_project", "Edit the timeline", STEPS,
          {"project": _P, "summary": {"type": "string", "description": "What this change does, in a few plain words. The person sees it, and can undo it by this name."},
           "steps": {"type": "array", "items": {"type": "object", "properties": {"op": {"type": "string", "enum": list(ai_edit.OPS)}}, "required": ["op"]}, "minItems": 1, "maxItems": 200}}, ("project", "summary", "steps")),
    _tool("remove_silence", "Cut the pauses", "Finds the pauses between spoken words and cuts them out of the whole film.",
          {"project": _P, "longer_than": {"type": "number", "description": "Pauses longer than this many seconds are cut (0.7)"}, "keep": {"type": "number", "description": "Seconds left on each side of a cut (0.12)"}, "language": _S}, ("project",)),
    _tool("add_captions", "Add captions", "Listens to the film and puts captions on it, in the place of earlier captions.",
          {"project": _P, "style": {"type": "string", "enum": list(ai_edit.CAPTIONS)}, "words": {"type": "integer", "minimum": 1, "maximum": 8, "description": "Most words at once (3)"},
           "y": {"type": "number", "description": "Height, 0 top to 1 bottom (0.78)"}, "language": _S}, ("project",)),
    _tool("keep_subject_in_frame", "Reframe", "Finds the person or subject in every clip and keeps it in the picture, for example to make 9:16 out of 16:9. The frame follows a person who walks, softly and without shaking, and starts afresh at every cut.",
          {"project": _P, "aspect": {"type": "string", "enum": list(studio.SIZES), "description": "Gives the film this shape first"}, "ids": {"type": "array", "items": _S, "description": "Only these clips"},
           "follow": {"type": "boolean", "description": "false: every clip gets one fixed frame"}}, ("project",)),
    _tool("edit_media", "Work on one file", "Makes a new file from one in Media, on this computer: " + "; ".join(f"{k}: {v}" for k, v in ai_more.WORK.items()) + ".",
          {"media": _S, "do": {"type": "string", "enum": list(ai_more.WORK)}, "start": _N, "end": _N, "at": _N, "times": {"type": "integer", "enum": [2, 4, 8]}, "curve": _S, "amount": _N, "brighten": _N, "only_main": {"type": "boolean"},
           "boxes": {"type": "array", "items": {"type": "array", "items": _N}, "description": "[[left, top, width, height], ...], 0 to 1 of the picture"}, "shape": _S, "prompt": _S}, ("media", "do")),
    _tool("follow", "Make something follow", "A text or an overlay moves with a face or a thing in the video under it (motion tracking), for labels, arrows, blurs and stickers that stick.",
          {"project": _P, "item": {"type": "string", "description": "Id of the text or overlay"}, "face": {"type": "boolean"}, "box": {"type": "array", "items": _N, "description": "[left, top, width, height] around the thing, 0 to 1 of the film's frame, at the moment the item starts"},
           "centered": {"type": "boolean", "description": "Sit right on it, instead of keeping the distance it has now"}}, ("project", "item")),
    _tool("cut_cameras", "Cut several cameras", "Videos of the same moment from two or more cameras: lines them up by their sound and cuts to whoever speaks, at the end of the timeline.",
          {"project": _P, "media": {"type": "array", "items": _S, "minItems": 2, "maxItems": 25}, "wide": {"type": "string", "description": "The camera that shows everyone"}, "sound": {"type": "string", "description": "The camera with the best sound (the first)"},
           "shortest": {"type": "number", "description": "Shortest shot in seconds (2)"}, "every": {"type": "number", "description": "Change the camera every so many seconds, when nobody speaks (music, sport)"}, "start": _N, "end": _N}, ("project", "media")),
    _tool("dub_captions", "Speak it in another language", "A new voice in another language, at the times of the captions. The first call gives the sentences to translate; the second call takes your translations as lines.",
          {"project": _P, "language": {"type": "string", "enum": ai_more.dub_languages()}, "lines": {"type": "array", "items": _S}, "man": {"type": "boolean"}, "original_volume": {"type": "number", "description": "How loud the first voice stays, 0 to 1 (0)"}}, ("project", "language")),
    _tool("find_beats", "Find the beat", "The tempo and beat times of a music file, for cutting on the beat. Times are in the file.", {"media": _S}, ("media",), True),
    _tool("plan_film", "Plan a film as a storyboard", "Plans a film scene by scene and builds its first timeline. You are the writer: send your own scenes (3 to 9 seconds each, a strong first line, one thought per scene). With only a topic or a script you get a simple first board back to improve. The person sees and edits the board in the editor (Production > Storyboard). build: true speaks the words, finds the pictures, adds headlines, captions, camera moves and music, and lays it all out; then look at it and refine it with edit_project.",
          {"project": {"type": "string", "description": "Project id. Without it, build makes a new project"}, "topic": _S, "script": {"type": "string", "description": "Spoken text; # headings start a scene"}, "seconds": {"type": "number", "description": "Wished length"},
           "scenes": {"type": "array", "maxItems": 60, "description": "Your board, in order", "items": {"type": "object", "additionalProperties": False, "properties": {
               "secs": _N, "find": {"type": "string", "description": "What the picture shows, 1 to 3 plain words for the search"}, "head": {"type": "string", "description": "Headline on the picture, 2 to 6 words"}, "say": {"type": "string", "description": "Spoken words"},
               "move": {"type": "string", "enum": ["auto", "none", "zoom-in", "zoom-out", "pan-left", "pan-right"]}, "media": {"type": "string", "description": "Media id or file name, when you already know the picture"}, "note": {"type": "string", "description": "A note for the person; it is not in the film"}}}},
           "mood": {"type": "string", "description": "Music mood from options kind=music"}, "voice": {"type": "string", "description": "From options kind=voices, or none"}, "captions": {"type": "boolean"}, "music": {"type": "boolean"},
           "pictures": {"type": "string", "enum": ["mine", "free"], "description": "mine (default): only the person's files. free: also free libraries on the internet"},
           "build": {"type": "boolean", "description": "Make the timeline"}, "replace": {"type": "boolean", "description": "Needed when the project already has a timeline"}, "name": _S, "aspect": {"type": "string", "enum": list(studio.SIZES), "description": "Shape of a new project (9:16)"}}),
    _tool("make_thumbnail", "Make a thumbnail", "Makes a finished thumbnail of a film and adds it to Media: it finds the sharpest, best lit moment with open eyes and an expression, gives the face light, can put the person in front of a calm background, and sets a few big designed words where they never cover the face. You see every picture. Keep the words short (2 to 5).",
          {"project": _P, "title": {"type": "string", "maxLength": 90, "description": "The words on it; without it there are none"}, "big_word": {"type": "string", "description": "The word that matters most"},
           "design": {"type": "string", "description": "A name from options kind=text_designs, such as power, slab, solid, sticker"}, "accent": {"type": "string", "description": "#rrggbb"},
           "shape": {"type": "string", "enum": ["16:9", "9:16", "1:1"], "description": "1280x720, 1080x1920 or 1080x1080. Without it: as the film"},
           "at": {"type": "number", "description": "This moment of the film (seconds) instead of the best one"}, "media": {"type": "string", "description": "A frame of this file instead"}, "time": {"type": "number", "description": "Seconds in that file"},
           "cutout": {"type": "boolean", "description": "Cuts the person out, with an outline"}, "background": {"type": "string", "enum": ["blur", "clean", "keep"], "description": "With cutout: blurred without the person, a plain color, or as it was"},
           "lift": {"type": "boolean", "description": "false: leaves the light of the face as it is"}, "count": {"type": "integer", "minimum": 1, "maximum": 4, "description": "Several to choose from"}, "format": {"type": "string", "enum": ["png", "jpg"]}}, ("project",)),
    _tool("make_voice", "Speak a text", "Makes a voice-over from text on this computer, free, and adds it to Media. When the person added a key of ElevenLabs or OpenAI, options kind=voices lists those voices too; they cost the person money, so use one only when the person asked for it.",
          {"text": _S, "voice": {"type": "string", "description": "A name from options kind=voices (auto picks by language)"}, "speed": _N}, ("text",)),
    _tool("make_music", "Make music", "Composes an original music track on this computer, free to use, and adds it to Media.",
          {"mood": {"type": "string", "enum": list(music_gen.MOODS)}, "track": {"type": "string", "description": "A track name of that mood, from options kind=music; without it the first"}, "seconds": {"type": "number", "minimum": 5, "maximum": 600}}, ("mood",)),
    _tool("make_sound", "Make a sound effect", "Makes one sound effect (whoosh, click, impact and hundreds more), free to use, and adds it to Media.", {"name": {"type": "string", "description": "From options kind=sounds"}}, ("name",)),
    _tool("find_free_media", "Search free music, sounds, pictures and videos", "Searches open libraries (Openverse, Wikimedia Commons; Pexels and Pixabay when the person added their free key) for files that may be used and changed in any film. Search in English, with plain words: funny ukulele, crowd laughing, city at night. name_the_maker: true means the film's description has to name the maker; the studio keeps those lines.",
          {"kind": {"type": "string", "enum": list(free_media.KINDS)}, "search": _S, "library": {"type": "string", "enum": list(studio_kit.STOCK)}, "page": {"type": "integer", "minimum": 1}, "count": {"type": "integer", "minimum": 1, "maximum": 40}}, ("kind", "search"), True),
    _tool("find_local_media", "Search My Libraries", "Searches the folders that the person set up once for all projects (My Libraries: memes, sounds, music, B-roll, brand files). An id it gives works at once wherever a tool takes media, for example add_clip or add_audio: nothing has to be imported. Look here before you search the internet. Without search it gives the newest files and the names of the libraries.",
          {"search": {"type": "string", "description": "Words of the file name, folder, tags or title. All of them have to fit"}, "kind": {"type": "string", "enum": list(libraries.ASKED)}, "library": {"type": "string", "description": "Name of one library"},
           "page": {"type": "integer", "minimum": 1}, "count": {"type": "integer", "minimum": 1, "maximum": 60}}, (), True),
    _tool("get_free_media", "Download free media", "Downloads files that find_free_media found and adds them to Media, ready for the timeline.", {"ids": {"type": "array", "items": _S, "minItems": 1, "maxItems": 10}}, ("ids",)),
    _tool("view_project", "Look at the film", "Real frames of the edited film at the given times, with all titles, captions, effects and overlays. Use it to check your work.",
          {"project": _P, "times": {"type": "array", "items": _N, "maxItems": 12, "description": "Seconds on the timeline"}, "count": {"type": "integer", "minimum": 1, "maximum": 12}}, ("project",), True),
    _tool("scene_guide", "How to make video from code", "How to write scenes: videos made of HTML, CSS and motion, for any drawn or animated picture or a whole film. Without a topic: the working order, a page to start from and the list of topics (motion, text, look, story, charts, overlay, footage, sound, space, react, ready styles).",
          {"topic": _S}, read=True),
    _tool("find_blocks", "Search ready blocks", "82 ready animated blocks for scenes, for any shape: titles, names, captions, charts, maps, phones, transitions, overlays, backgrounds, 3D, photos, hand drawing, logos, code. Without a search: the groups.",
          {"search": _S, "count": {"type": "integer", "minimum": 1, "maximum": 40}}, read=True),
    _tool("list_scenes", "List scenes", "Scenes made so far, newest first.", {}, read=True),
    _tool("make_scene", "Make a scene", "A new scene from code (HTML in index.html, or React in scene.tsx), from ready blocks, or both. Answers with what is wrong in it. Nothing is on the timeline yet: view_scene, then place_scene.",
          {"name": _S, **_SCENE, "see_through": {"type": "boolean", "description": "For an overlay: the scene has no background of its own"}, "seconds": {"type": "number", "description": "Whole length, when blocks or scene.tsx become the scene"}, "aspect": {"type": "string", "enum": list(studio.SIZES), "description": "Shape, for scene.tsx and for blocks that fit any size (16:9)"}, "fps": {"type": "integer", "minimum": 1, "maximum": 120, "description": "For scene.tsx (30)"},
           "folder": {"type": "string", "description": "Absolute path of a scene folder on this computer (with an index.html) to start from; it is copied"}}, ("name",)),
    _tool("edit_scene", "Change a scene", "Changes the code, the fields or the values of a scene, or brings an earlier version back. Nothing is kept if one part does not fit. Answers with the difference and with what is wrong now. The open editor shows it at once.",
          {"scene": _SC, "edits": {"type": "array", "items": {"type": "object", "properties": {"path": _S, "old": _S, "new": _S, "all": {"type": "boolean"}, "lines": {"type": "array", "items": {"type": "integer"}, "minItems": 1, "maxItems": 2}, "after": {"type": "integer"}}, "required": ["new"]}, "description": "Each one: old and new (old is there once, or all: true for every place), or lines: [first, last] and new, or after: line and new to put lines in. Line numbers are those read_scene showed. path is index.html when left out"},
           "patch": {"type": "string", "description": "A unified diff instead of edits, for several files at once. Its line numbers need not be right"},
           "fields": {"type": "object", "description": "{field id: new value}: the shortest way to another word, color, number, length (seconds) or picture. The ids are in read_scene. Used alone"},
           "restore": {"type": "string", "description": "Id of a version from read_scene: the code as it was then. Used alone"},
           **_SCENE, "remove": {"type": "array", "items": _S}, "name": _S, "see_through": {"type": "boolean"}}, ("scene",)),
    _tool("read_scene", "Read a scene", "The files, fields and index.html of a scene; other files of it; a search in all its files; or its earlier versions.",
          {"scene": _SC, "path": _S, "paths": {"type": "array", "items": _S, "maxItems": 20, "description": "Several files at once"}, "lines": {"type": "array", "items": {"type": "integer"}, "minItems": 1, "maxItems": 2, "description": "[first, last] of path, with line numbers"}, "numbers": {"type": "boolean", "description": "Line numbers before each line, for edits with lines"},
           "search": {"type": "string", "description": "Finds this in every file and answers with file, line and text"}, "regex": {"type": "boolean"}, "versions": {"type": "boolean", "description": "The versions from before each change, newest first"}, "compare": {"type": "string", "description": "Id of a version: what is different now, as a diff"}}, ("scene",), True),
    _tool("scene_layers", "The layers of a scene", "What lies inside a scene as a tree: every text, picture, shape and group with its id, its time, its place in the frame, and the file and line of its code. hide and show switch layers off and on, move gives them another place, size and turn on top of what their code does, both without touching their code.",
          {"scene": _SC, "hide": {"type": "array", "items": _S, "maxItems": 100, "description": "Ids of layers"}, "show": {"type": "array", "items": _S, "maxItems": 100},
           "move": {"type": "array", "maxItems": 100, "description": "x and y in pixels of the scene from its own place, scale 1 is its own size, rotate in degrees. What is left out stays; reset puts it back.",
                    "items": {"type": "object", "properties": {"layer": _S, "x": _N, "y": _N, "scale": _N, "rotate": _N, "reset": {"type": "boolean"}}, "required": ["layer"], "additionalProperties": False}}}, ("scene",)),
    _tool("view_scene", "Look at a scene", "Real frames of a scene, before it is on the timeline.",
          {"scene": _SC, "times": {"type": "array", "items": _N, "maxItems": 12}, "count": {"type": "integer", "minimum": 1, "maximum": 12}}, ("scene",), True),
    _tool("place_scene", "Put a scene in the film", "Puts the scene on the timeline at once; the editor shows it from its code while its video is made in the background. If the project already shows it, the new version takes its place there. It is also in Media afterwards.",
          {"scene": _SC, "project": _P, "as": {"type": "string", "enum": ["clip", "overlay"], "description": "clip: on the main track (default). overlay: on top of the film, over the whole frame (default for see-through scenes)"},
           "start": {"type": "number", "description": "Seconds on the timeline; a clip without it goes to the end"}, "x": _N, "y": _N, "width": {"type": "number", "description": "Overlay: share of the frame's width, for a scene that should not fill it"},
           "track": {"type": "string", "description": "Overlay: the name of its track, such as Cards or Logo. A new name makes a new track"},
           "again": {"type": "boolean", "description": "Put it in one more time although it is there already"}, "quality": {"type": "string", "enum": ["draft", "looks", "delivery"]}}, ("scene", "project")),
    _tool("make_versions", "Many versions of a scene", "Renders one scene several times with other values, for example one film per name, language or price. Each version is added to Media. Give `values` for the blocks of a scene (as in edit_scene), or `fields` for any word, color or picture in it: their ids are in the fields that read_scene shows.",
          {"scene": _SC, "versions": {"type": "array", "minItems": 1, "maxItems": 50, "items": {"type": "object", "properties": {"name": _S, "values": {"type": "object"}, "fields": {"type": "object", "description": "{field id: new value}. seconds sets the length; a picture or sound takes a media id"}}, "required": ["name"]}}}, ("scene", "versions")),
    _tool("capture_website", "Capture a website", "Opens a web page and brings back its look: pictures of it, colors, fonts, words, logos and images, to make a video about it. Use its id as site in make_scene.",
          {"url": _S}, ("url",)),
    _tool("measure_media", "Measure a video", "Exact facts about a video or sound file: cuts, moments when something changes, brightness and color, faces, sound (hits, loudness, silence), or how alike two videos move. Use it to rebuild or match a video the person shows you.",
          {"media": _S, "what": {"type": "string", "enum": list(scenes.MEASURE)}, "start": _N, "end": _N, "against": {"type": "string", "description": "Another video to compare with, for movement and look"}}, ("media", "what"), True),
    _tool("match_color", "Match the colors of a reference", "Makes clips look like a reference picture or video: brightness, contrast, warmth of shadows and highlights, and how strong the colors are are measured in both, and the clips get an ordinary color grade that brings them there. It takes the place of the color grade they had; vignette, grain and blur stay. Look at the film afterwards with view_project: a reference with a very different subject may need a lower strength.",
          {"project": _P, "reference_path": {"type": "string", "description": "A media id, an id from find_local_media, or the path of a file in a folder of My Libraries"},
           "target_ids": {"type": "array", "items": _S, "description": "Clips and overlays to change. Without it: every clip"}, "strength": {"type": "number", "description": "0 to 1. 1 is all the way (default)"},
           "part": {"type": "array", "items": _N, "description": "[start, end] in seconds: only this part of a reference video"}}, ("project", "reference_path")),
    _tool("save_look", "Save a color look", "Keeps the color grade of a clip with a name, for all projects of the person. Use it later as grade in edit_project; options grades lists the saved ones as my_looks. Save one when the person asks for it.",
          {"project": _P, "id": {"type": "string", "description": "The clip or overlay with the grade"}, "name": _S}, ("project", "id", "name")),
    _tool("undo", "Undo your last change", "Takes back the last change an AI app made to this project.", {"project": _P}, ("project",)),
    _tool("show_to_user", "Show it to the person", "Opens the project in the editor on this computer and gives its link. With finished=true it opens the exported video.",
          {"project": _P, "finished": {"type": "boolean"}, "message": {"type": "string", "description": "A short note shown in the editor"}}, ("project",)),
    _tool("read_notes", "Read the person's notes", "What the person wrote on the film in the editor, each at its moment and with what is there. With wait it listens for new notes, or for their OK.",
          {"project": _P, "wait": {"type": "number", "description": "Seconds to wait for a new note, up to 40"}}, ("project",), True),
    _tool("answer_note", "Answer a note", "Ticks a note off after you did it, with a few words the person reads next to it.",
          {"project": _P, "note": _S, "did": {"type": "string", "description": "What you changed, or why not, in one short sentence"}, "done": {"type": "boolean", "description": "false leaves it open, for a question back"}}, ("project", "note", "did")),
    _tool("check_film", "Check the film", "Looks for mistakes before an export: something over a face, text that runs out of the picture or lies under a phone app's buttons, cuts inside a spoken word, black pictures, captions too fast to read, soft enlarged clips, color work that turned a shot dark or red. Shows the frames where it found something.",
          {"project": _P, "times": {"type": "array", "items": _N, "description": "Moments to look at. Without it: every title, picture and clip, up to 14"}}, ("project",), True),
    _tool("export_video", "Export", "Renders the finished video file into the Videos folder, or into output_dir, and checks it: length, loudness, and every place where the picture is black or frozen, a caption is cut off or the sound is too loud, with its time. Fix those places and export again. An older file is never replaced. Answers when done, or with a job to wait for.",
          {"project": _P, "approved_by_person": {"type": "string", "description": "Only when the person wants to approve first and did so in the chat: their own words"}, "quality": {"type": "string", "enum": ["draft", "looks", "delivery"], "description": "draft is fast, delivery is the best"}, "resolution": {"type": "string", "enum": ["project", "720", "1440", "2160"]},
           "format": {"type": "string", "enum": ["mp4", "hevc", "av1", "webm", "gif", "prores", "dnxhr", "png", "tiff", "exr", "audio", "wav", "mp3", "flac"], "description": "png, tiff and exr are picture sequences"},
           "fps": {"type": "integer", "enum": list(studio.EXPORT_FPS)}, "aspect": {"type": "string", "enum": list(studio.SIZES), "description": "Another shape for this export only. The subject of every clip stays in the picture"}, "start": _N, "end": {"type": "number", "description": "Only this part of the film"},
           "see_through": {"type": "boolean", "description": "Nothing behind the picture (webm, prores, png, tiff, exr)"}, "file_name": {"type": "string", "description": "With or without an extension. If the file is there already, the new one gets -v2"},
           "output_dir": {"type": "string", "description": "Absolute path of the folder to save in, when the person named one. Without it: Videos/Edited"}}, ("project",)),
    _tool("wait_for", "Wait for a job", "Waits for a job that was still working, and gives its result.", {"job": _S}, ("job",), True),
]
NAMES = {t["name"]: t for t in TOOLS}
READ = {t["name"] for t in TOOLS if t["annotations"]["readOnlyHint"]}


# ── helpers ───────────────────────────────────────────────────────────────────
def _text(v) -> dict:
    return {"type": "text", "text": v if isinstance(v, str) else json.dumps(v, ensure_ascii=False, separators=(",", ":"))}


def _jpeg(im, side: int = 720) -> dict:
    im = im.convert("RGB")
    im.thumbnail((side, side))
    b = io.BytesIO()
    im.save(b, "JPEG", quality=80)
    return {"type": "image", "data": base64.b64encode(b.getvalue()).decode(), "mimeType": "image/jpeg"}


def _sheet(pics: list, times: list) -> dict:
    """Several frames on one picture, each with its time: far fewer tokens than one picture each."""
    from PIL import Image, ImageDraw, ImageFont
    w, h = pics[0].size
    cols = min(len(pics), 4 if h >= w else 3)
    tw = 1440 // max(cols, 3)
    th = round(tw * h / w)
    rows = (len(pics) + cols - 1) // cols
    out = Image.new("RGB", (cols * tw + (cols - 1) * 8, rows * (th + 30)), "#14161b")
    d = ImageDraw.Draw(out)
    font = ImageFont.load_default(18)
    for i, (p, t) in enumerate(zip(pics, times)):
        x, y = (i % cols) * (tw + 8), (i // cols) * (th + 30)
        out.paste(p.convert("RGB").resize((tw, th)), (x, y + 26))
        d.text((x + 4, y + 2), f"{t:.2f} s", fill="#ffffff", font=font)
    return _jpeg(out, 1440)


def _spread(total: float, n: int) -> list[float]:
    return [round(total * (i + 0.5) / n, 2) for i in range(n)]


def _project(a: dict) -> dict:
    pid = str(a.get("project") or "")
    if not re.fullmatch(r"[0-9a-f]{6,16}", pid):
        raise Problem("That is not a project id. Use list_projects.")
    return studio.get(pid, UID, ADMIN)


def _link(pid: str, watch: bool = False) -> str:
    return f"{ORIGIN[0]}/?{'watch' if watch else 'project'}={pid}"


# ── changing a project, so that the person sees it and can take it back ───────
def _change(app, who: dict, pid: str, label: str, fn) -> tuple[dict, list]:
    label = " ".join(str(label or "").split())[:80] or "Edit"
    with _lock, studio._lock:
        cur = studio.get(pid, UID, ADMIN)
        if pid in studio._renders:
            raise Problem("This video is exporting. Wait until that is done, or ask the person to stop it.")
        if (cur.get("prod") or {}).get("lock"):
            raise Problem("The person has locked the picture of this project (Production > Cut Stages and Versions). Ask them to unlock it.")
        new = json.loads(json.dumps(cur))
        ids = fn(new) or []
        _keep(cur, who["app"], label)
        if not any(new.get(k) for k in ("clips", "texts", "audio", "overlays")) and any(cur.get(k) for k in ("clips", "texts", "audio", "overlays")):
            raise Problem("That would empty the whole project, so nothing was changed.")
        pr = _stamp(studio.save(pid, new, UID, ADMIN))
    if who["app"] != "You":  # by hand, from the page
        connect.seen(who["app"], who["where"], f"{pr['name']}: {label}")
    app.hub.emit("studio_edit", project=pid, by=who["app"], label=label, ids=ids[:200], at=pr["ai_at"], dur=studio.duration(pr))
    return pr, ids


def _stamp(pr: dict) -> dict:
    """Marks an AI change: an open editor that does not have it yet can't save over it (studio_routes)."""
    pr["ai_at"] = round(time.time(), 3)
    studio._write(studio._pp(pr["id"]), pr)
    return pr


def _keep(pr: dict, name: str, label: str) -> None:
    """A version before every AI change. The first one of a sitting is pinned, so the person's own cut never falls off the list."""
    folder = studio.HISTORY / pr["id"]
    old = [(f, studio._read(f) or {}) for f in sorted(folder.glob("*.json"))] if folder.is_dir() else []
    mine = [(f, h) for f, h in old if h.get("ai")]
    first = not mine or time.time() - mine[-1][1].get("at", 0) > 1800
    had = {f for f, _ in old}
    studio._snapshot(pr, f"Before {name}: {label}", force=True, pin=first)
    for f in set(folder.glob("*.json")) - had if folder.is_dir() else ():
        studio._write(f, {**(studio._read(f) or {}), "ai": name, "first": first})
    for f, h in [x for x in mine if x[1].get("first")][:-3] if first else []:  # the newest four sittings stay pinned
        studio._write(f, {k: v for k, v in h.items() if k != "pin"})


def undo(app, who: dict, pid: str) -> dict:
    with _lock:
        studio.get(pid, UID, ADMIN)
        hit = next(((f, h) for f in sorted((studio.HISTORY / pid).glob("*.json"), reverse=True) if (h := studio._read(f) or {}).get("ai") and not h.get("undone")), None)
        if not hit:
            raise Problem("There is no AI change to take back.")
        f, h = hit
        label = h["label"].split(": ", 1)[-1]
        back = studio.history_get(pid, f.stem, UID, ADMIN)
        pr = _stamp(studio.save(pid, back, UID, ADMIN))
        studio._write(f, {**h, "undone": True})
    app.hub.emit("studio_edit", project=pid, by=who["app"], label=f"Undone: {label}", ids=[], at=pr["ai_at"], dur=studio.duration(pr))
    return {"undone": label, "timeline": ai_edit.view(pr)}


# ── jobs ──────────────────────────────────────────────────────────────────────
_jobs: dict[str, dict] = {}


def _job(fn, name: str) -> dict:
    jid = uuid.uuid4().hex[:8]
    j = _jobs[jid] = {"id": jid, "name": name, "done": threading.Event(), "at": time.time()}
    for k in [k for k, x in _jobs.items() if x["done"].is_set() and time.time() - x["at"] > 7200]:
        _jobs.pop(k, None)

    def run():
        try:
            j["out"] = fn()
        except Exception as e:  # handed to whoever waits
            j["err"] = e
        finally:
            j["done"].set()
    threading.Thread(target=run, daemon=True, name=f"ai-{name}").start()
    return j


def _await(j: dict):
    if not j["done"].wait(WAIT):
        return [_text({"still_working": j["name"], "job": j["id"], "seconds": round(time.time() - j["at"]), "next": "Call wait_for with this job."})]
    if "err" in j:
        raise j["err"]
    return j["out"]


# ── the tools ─────────────────────────────────────────────────────────────────
def _options(a: dict) -> dict:
    kind, q = a.get("kind"), str(a.get("search") or "").lower().strip()
    if kind == "voices":
        from . import cloud_voices
        from .studio_tools import VOICES
        got = {**{k: v[0] for k, v in VOICES.items() if k != "clone"}, **{v["id"]: f"{v['name']}, {v['who']} (the person's own account pays for it)" for v in cloud_voices.voices(UID, ai=True)}}
    elif kind == "nodes":
        return ai_more.nodes(q)
    elif kind == "exports":
        from . import renders
        l = [r for r in renders.every(UID, ADMIN)["renders"] if not q or q in f"{r['name']} {r['title']}".lower()]
        return {"exports": [{"file": r["out"], "project": r["project"], "title": r["title"], "made": time.strftime("%Y-%m-%d %H:%M", time.localtime(r["at"])),
                             **({"seconds": r.get("secs"), "size": f"{r['w']}x{r['h']}" if r.get("w") else "", "still_there": r["there"]} if r["status"] == "done" else {"failed": r.get("why")})} for r in l[:50]]}
    elif kind == "settings":
        return {"settings": ai_more.deep()}
    elif kind == "music":
        from .music_gen import MOODS
        got = {k: [n for n, _ in v[1]] for k, v in MOODS.items()}
        if not q:
            got = {k: v[:4] for k, v in got.items()}
    elif kind == "sounds":
        from .asset_packs import SFX
        from .sfx_gen import CATS
        got = {"Basics": list(SFX), **{label: list(x) for label, x in CATS.values()}}
        if q:
            got = {k: [n for n in v if q in n.lower() or q in k.lower()] for k, v in got.items()}
            return {k: v for k, v in got.items() if v} or {"found": "nothing", "try": "whoosh, click, pop, impact, riser, bell"}
        return {k: f"{len(v)} sounds, such as {', '.join(v[:4])}" for k, v in got.items()} | {"next": "Search for a word or a group to see the names."}
    elif kind == "text_designs":
        return {"text_designs": {k: f"{d['name']} ({dict(studio.DESIGN_CATS)[d['cat']]})" for k, d in studio.DESIGNS.items() if not q or q in f"{k} {d['name']} {d['cat']} {dict(studio.DESIGN_CATS)[d['cat']]}".lower()},
                "use": "add_text {design: name, big_word: the word that matters, accent: '#rrggbb'}. For captions pick one of the cap- names and use the same one for the whole film; for titles change the design from one to the next."}
    elif kind == "animations":
        return {"text and overlay in": list(studio.ANIMS), "text out (animation_out)": list(studio.OUTS), "repeating (loop)": list(studio.LOOPS), "word moves (captions, word_move)": list(studio.WORD_MOVES),
                "clip animation": {k: list(v) for k, v in studio.MOTION.items() if k in ("in", "out", "loop")}, "camera moves (motion)": list(studio.MOTIONS)}
    else:
        got = {"transitions": studio.TRANS, "effects": studio.EFX, "filters": studio.FILTERS, "grades": [*studio.PRESETS, *looks.names()], "text_effects": studio.TEXTFX, "caption_styles": ai_edit.CAPTIONS, "fonts": [*studio.FONTS, *NAMED_FONTS]}.get(kind)
        if got is None:
            raise Problem("Unknown kind.")
        names = [k for k in got if not q or q in k.lower()]
        if kind == "grades":  # those of the person apart, so that nobody takes them for ours
            own = looks.names()
            return {"grades": [k for k in names if k in studio.PRESETS], **({"my_looks": [k for k in names if k in own]} if own else {})}
        return {kind: names or difflib.get_close_matches(q, list(got), 10, 0.3)}
    if q:
        got = {k: v for k, v in got.items() if q in k.lower() or q in str(v).lower()} or got
    return {kind: got}


def _media(k: str, it: dict) -> dict:
    return {"id": k, "name": it["name"], "kind": it["kind"], **({"seconds": round(it["duration"], 2)} if it["kind"] != "image" else {}),
            **({"size": f"{it['w']}x{it['h']}"} if it.get("w") else {}), **({"sound": bool(it.get("has_audio"))} if it["kind"] == "video" else {})}


def _import(a: dict, who: dict) -> dict:
    if who["where"] != "This computer":
        raise Problem("Only an AI app on this computer can open files here. Ask the person to add them in the editor.")
    files, bad = [], []
    ok = studio.VIDEO_EXT | studio.AUDIO_EXT | studio.IMAGE_EXT if isinstance(studio.VIDEO_EXT, (set, frozenset)) else {*studio.VIDEO_EXT, *studio.AUDIO_EXT, *studio.IMAGE_EXT}
    for p in (a.get("paths") or [])[:200]:
        f = Path(str(p)).expanduser()
        if not f.is_absolute():
            bad.append({"path": str(p), "why": "Give the whole path."})
        elif f.is_dir():
            files += sorted(x for x in f.iterdir() if x.suffix.lower() in ok)[:200]
        else:
            files.append(f)
    out = []
    for f in files[:300]:
        try:
            m = studio.add_media(f, UID)
            out.append(m["id"])
        except (*KNOWN, OSError) as e:
            bad.append({"path": str(f), "why": str(e)})
    while any(studio.hdr_wait(k) for k in out):  # phone HDR: a small copy in normal colors first, so every look at it is right
        time.sleep(0.2)
    now = studio.media()
    return {"media": [_media(k, now[k]) for k in out if k in now], **({"not_added": bad} if bad else {})}


def _view_media(a: dict) -> list:
    from PIL import Image
    mid = ai_edit.media_id(a.get("media"))
    it = studio.media()[mid]
    if it["kind"] == "audio":
        raise Problem("This is a sound. Use transcript or find_beats.")
    if it["kind"] == "image":
        with Image.open(studio.media_path(mid)) as im:
            return [_text(_media(mid, it)), _jpeg(im, 1200)]
    n = max(1, min(16, int(a.get("count") or 9)))
    ts = [max(0.0, min(float(t), it["duration"] - 0.05)) for t in (a.get("times") or [])[:16]] or _spread(it["duration"], n)
    pics, src = [], studio.media_path(mid)
    if it.get("hdr") and studio.proxy_file(mid).is_file():
        src = studio.proxy_file(mid)  # the original has HDR colors, which look washed out here
    for t in ts:
        r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{t:.3f}", "-i", str(src), "-frames:v", "1", "-vf", "scale='min(720,iw)':-2", "-f", "image2pipe", "-c:v", "png", "-"],
                           capture_output=True, creationflags=NO_WINDOW, timeout=60)
        if r.stdout:
            pics.append(Image.open(io.BytesIO(r.stdout)))
    if not pics:
        raise Problem("No picture could be read from this file.")
    return [_text({**_media(mid, it), "frames_at": ts}), _sheet(pics, ts)]


def _words(a: dict) -> list:
    lang = str(a.get("language") or "auto")
    if a.get("media"):
        mid = ai_edit.media_id(a["media"])
        return [(w["s"], w["e"], w["w"]) for w in studio_ai.words_of(mid, lang)]
    pr = _project(a)
    video, tracks = studio_ai.spoken_parts(pr)
    for parts in (video, tracks):  # the pictures' own sound first; a voice-over when nobody talks in them
        got = studio_ai.placed(parts, {m: studio_ai.words_of(m, lang) for m in dict.fromkeys(x[0] for x in parts)})
        if got:
            return got
    return []


def _transcript(a: dict) -> dict:
    if not a.get("media") and not a.get("project"):
        raise Problem("Give a project or a media file.")
    ws = _words(a)
    if not ws:
        return {"text": "", "note": "No speech was heard."}
    if a.get("words"):
        return {"words": [[round(s, 2), round(e, 2), w] for s, e, w in ws]}
    return {"lines": [f"[{x['start']:.2f} - {x['start'] + x['dur']:.2f}] {x['text']}" for x in studio_ai.lines(ws, {"chars": 80, "lines": 2, "least": 0.3})]}


def _silence(app, who, a: dict) -> dict:
    pr = _project(a)
    least, keep = max(0.25, float(a.get("longer_than") or 0.7)), max(0.0, min(0.5, float(a.get("keep") if a.get("keep") is not None else 0.12)))
    ws = _words(a)
    if not ws:
        raise Problem("No speech was heard, so there are no pauses to cut.")
    st = studio.clip_starts(pr["clips"])
    end = max([s + ai_edit.length(c) for s, c in zip(st, pr["clips"])] or [studio.duration(pr)])
    gaps, last = [], 0.0
    for s, e, _ in [*ws, (end, end, "")]:
        if s - last > least and s - last - 2 * keep > 0.05:
            gaps.append([round(last + (keep if last else 0), 3), round(s - (keep if s < end else 0), 3)])
        last = max(last, e)
    if not gaps:
        return {"cut": 0, "note": f"There is no pause longer than {least:g} s."}
    pr, _ = _change(app, who, pr["id"], f"Cut {len(gaps)} pauses", lambda q: ai_edit.step(q, {"op": "cut", "ranges": gaps}))
    return {"cut": len(gaps), "seconds_removed": round(sum(b - a for a, b in gaps), 2), "timeline": ai_edit.view(pr)}


def _captions(app, who, a: dict) -> dict:
    ws = _words(a)
    if not ws:
        raise Problem("No speech was heard, so there is nothing to caption.")
    style = ai_edit.CAPTIONS[ai_edit.pick(a.get("style") or "highlight", ai_edit.CAPTIONS, "caption style")]
    n, caps, part = max(1, min(8, int(a.get("words") or 3))), [], []
    for i, w in enumerate(ws):  # a caption never runs from one sentence into the next
        part.append(w)
        if i == len(ws) - 1 or re.search(r"[.?!।…]$", w[2].strip()):
            caps += studio_ai.group(part, n)
            part = []
    caps = [{**c, "dur": round(min(c["dur"], caps[i + 1]["start"] - c["start"]), 3) if i + 1 < len(caps) else c["dur"]} for i, c in enumerate(caps)]  # one after the other, never two at once
    y = float(a.get("y") or 0.78)

    def go(q):
        size = style["size"] * q["w"] / 1080 if q["w"] < q["h"] else style["size"]
        new = [{"id": ai_edit.new_id(), "text": c["text"], "start": c["start"], "dur": c["dur"], "x": 0.5, "y": y, "bg": "", "font": "bold", **style, "size": size, "cap": True} for c in caps]
        q["texts"] = [x for x in q["texts"] if not x.get("cap")] + new
        return [x["id"] for x in new]
    pr, _ = _change(app, who, _project(a)["id"], f"Added {len(caps)} captions", go)
    return {"captions": len(caps), "lines": [f"[{c['start']:.2f}] {c['text']}" for c in caps][:400], "duration": studio.duration(pr),
            "next": "Check the spelling here, and fix a wrong word with edit_project: set {ids: [caption id], text}. get_project detail=full lists the ids."}


def _reframe(app, who, a: dict) -> dict:
    pr = _project(a)
    size = studio.SIZES[ai_edit.pick(a["aspect"], studio.SIZES, "aspect")] if a.get("aspect") else (pr["w"], pr["h"])
    got = studio_ai._reframe(pr["id"], {**pr, "w": size[0], "h": size[1]}, {"ids": a.get("ids") or [], "follow": a.get("follow")})
    focus = got["focus"]
    if not focus:
        raise Problem("There is no video or picture here to reframe.")

    def go(q):
        q["w"], q["h"] = size
        for c in q["clips"]:
            c.update(focus.get(c["id"]) or {})
        return list(focus)
    _change(app, who, pr["id"], "Kept the subject in the picture", go)
    return {"clips": len(focus), "following_a_person": got["moving"], "size": f"{size[0]}x{size[1]}", "next": "Look at the result with view_project."}


def _plan(app, who: dict, a: dict) -> dict:
    from . import cloud_voices, storyboard
    pr = _project(a) if a.get("project") else None
    had = storyboard.clean(((pr or {}).get("prod") or {}).get("board"))
    if a.get("scenes"):
        b = {**had, "scenes": [{**x, **({"media": ai_edit.media_id(x["media"])} if x.get("media") else {})} for x in a["scenes"] if isinstance(x, dict)]}
    elif a.get("script") or a.get("topic"):
        b = storyboard.plan(a.get("topic") or "", a.get("script") or "", a.get("seconds") or 0)
    elif had["scenes"]:
        b = had
    else:
        raise Problem("Give scenes, a script or a topic.")
    b.update({k: a[k] for k in ("topic", "captions", "music", "pictures") if a.get(k) is not None})
    if a.get("mood"):
        b["mood"] = ai_edit.pick(a["mood"], storyboard.MOODS, "music mood")
    if v := a.get("voice"):
        if who_ := cloud_voices.split(str(v))[0]:
            if not next(x["ai"] for x in cloud_voices.state(UID)["l"] if x["id"] == who_):
                raise Problem("The person does not let AI apps use this voice service. Use a voice of the studio.")
        b["voice"] = str(v) if who_ or v == "none" else ai_edit.pick(v, {k: x for k, x in _voices_of_studio().items() if k != "clone"}, "voice")
    b = storyboard.clean(b)
    out = {"board": b, "seconds": round(sum(x["secs"] for x in b["scenes"]), 1)}
    if not a.get("build"):
        if pr:
            _change(app, who, pr["id"], "Wrote the storyboard", lambda q: q.setdefault("prod", {}).update(board=b))
        return {**out, "next": "Improve the scenes and call plan_film again with them. With build: true it becomes a timeline." if not a.get("scenes") else "build: true makes the timeline."}
    if cloud_voices.split(b["voice"])[0] and not next(x["ai"] for x in cloud_voices.state(UID)["l"] if x["id"] == cloud_voices.split(b["voice"])[0]):
        raise Problem("This board uses a voice service that the person does not let AI apps use. Give another voice.")
    if pr and any(pr.get(k) for k in ("clips", "texts", "audio", "overlays")) and not a.get("replace"):
        raise Problem("This project already has a timeline. With replace: true the storyboard takes its place (the person can undo it); or leave project out to get a new one.")
    w, h = (pr["w"], pr["h"]) if pr else studio.SIZES[ai_edit.pick(a.get("aspect") or "9:16", studio.SIZES, "shape")]
    r = storyboard.build(b, w, h, (pr or {}).get("fps") or 30, UID, ADMIN)
    if not pr:
        pr = studio.create(UID, str(a.get("name") or b["topic"])[:60], a.get("aspect") or "9:16")
        app.hub.emit("studio_new", project=pr["id"], by=who["app"])

    def go(q):
        q.update({k: r[k] for k in ("clips", "texts", "audio", "overlays", "adjust", "tracks")}, marks=[])
        q.setdefault("prod", {}).update(board=b)
        return [x["id"] for x in q["clips"]]
    pr, _ = _change(app, who, pr["id"], "Built the storyboard", go)
    return {"link": _link(pr["id"]), "timeline": ai_edit.view(pr), **({"notes": r["notes"]} if r["notes"] else {}), **({"credits": r["credits"], "say": "Name these makers in the description."} if r["credits"] else {}), "next": "Look at it with view_project, then refine it with edit_project."}


def _voices_of_studio() -> dict:
    from .studio_tools import VOICES
    return VOICES


def _thumbnail(a: dict) -> list:
    from . import thumbs
    pr = _project(a)
    o = {k: a[k] for k in ("title", "big_word", "at", "time", "cutout", "lift", "count") if a.get(k) is not None}
    if a.get("design"):
        o["design"] = ai_edit.pick(a["design"], studio.DESIGNS, "text design")
    if a.get("accent"):
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", str(a["accent"])):
            raise Problem("Write the accent as #rrggbb.")
        o["accent"] = str(a["accent"])
    if a.get("shape"):
        o["shape"] = ai_edit.pick(a["shape"], thumbs.SIZES, "shape")
    if a.get("background"):
        o["background"] = ai_edit.pick(a["background"], ("blur", "clean", "keep"), "background")
    if a.get("media"):
        o["media"] = ai_edit.media_id(a["media"])
    got, out, kind = thumbs.make(pr, o), [], "jpg" if a.get("format") == "jpg" else "png"
    folder = studio.DERIVED / "made" / secrets.token_hex(4)
    folder.mkdir(parents=True, exist_ok=True)
    for i, x in enumerate(got):
        f = folder / f"{re.sub(r'[^A-Za-z0-9 _-]+', '', pr['name'])[:50].strip() or 'Film'} thumbnail{' ' + 'ABCD'[i] if len(got) > 1 else ''}.{kind}"
        x["im"].save(f, "JPEG", quality=93, subsampling=0) if kind == "jpg" else x["im"].save(f, "PNG", optimize=True)
        m = studio.add_media(f, UID)
        mb = f.stat().st_size / 1e6
        out.append({"media": m["id"], "name": f.name, "size": "{}x{}".format(*x["im"].size), "megabytes": round(mb, 1), "from": x["m"], "time": x["t"], "face": x["face"], "design": x["design"] if x["word"] else None,
                    **({"note": "Some sites take at most 2 MB: use format jpg for them."} if mb > 2 else {})})
    pics = [x["im"] for x in got]
    return [_text({"thumbnails": out, "next": "Look at it: is the face clear, and can the words be read when it is small? The person can change it in Tools, Thumbnail Studio."}), *[_jpeg(p, 900 if len(pics) == 1 else 640) for p in pics]]


def _voice(a: dict) -> dict:
    from . import cloud_voices, studio_tools, voices
    v = str(a.get("voice") or "auto")
    if v == "clone":
        raise Problem("Copying a real person's voice is only possible by hand, in the editor.")
    if who := cloud_voices.split(v)[0]:
        if not next(x["ai"] for x in cloud_voices.state(UID)["l"] if x["id"] == who):
            raise Problem("The person does not let AI apps use this voice service. Use a voice of the studio.")
        m = studio_tools.speak(a.get("text"), v, "", float(a.get("speed") or 1), UID, ADMIN)
        return {"media": _media(m["id"], m), "next": "Place it with edit_project: add_audio."}
    if v != "bn" and (says := voices.need(studio.ROOT / voices.DIR, 40)):
        raise Problem(says)
    m = studio_tools.speak(a.get("text"), ai_edit.pick(v, studio_tools.VOICES, "voice"), "", float(a.get("speed") or 1), UID, ADMIN)
    return {"media": _media(m["id"], m), "next": "Place it with edit_project: add_audio."}


def _encode(src: list, name: str, af: str) -> dict:
    folder = studio.DERIVED / "made"
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / f"{re.sub(r'[^A-Za-z0-9 _-]+', '', name)[:60]}.m4a"
    if not out.exists():
        tmp = out.with_suffix(f".{uuid.uuid4().hex[:6]}.part")
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", *src, "-af", af, "-ac", "2", "-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-f", "mp4", str(tmp)], capture_output=True, creationflags=NO_WINDOW, timeout=300)
        if r.returncode or not tmp.exists():
            tmp.unlink(missing_ok=True)
            raise Problem("The sound could not be made.")
        tmp.replace(out)
    m = studio.add_media(out, UID)
    return {"media": _media(m["id"], m), "next": "Place it with edit_project: add_audio."}


def _free(a: dict) -> dict:
    r = free_media.get(UID, a["ids"])
    return {"media": [{**_media(i, studio.media().get(i) or m), "license": c["lic"], **({"credit": free_media.line(c)} if c["must"] else {})} for i, m, c in r["got"]], **({"not_added": r["bad"]} if r["bad"] else {})}


def _music(a: dict) -> dict:
    mood = ai_edit.pick(a.get("mood"), music_gen.MOODS, "music mood")
    tracks = dict(music_gen.MOODS[mood][1])
    name = ai_edit.pick(a["track"], tracks, "track of this mood") if a.get("track") else next(iter(tracks))
    secs = max(5.0, min(600.0, float(a.get("seconds") or 45)))
    with tempfile.TemporaryDirectory() as d:
        wav = Path(d) / "m.wav"
        music_gen.render(tracks[name], wav, secs)
        return _encode(["-i", str(wav)], f"{name} {round(secs)}s", f"atrim=0:{secs:.2f},afade=t=out:st={max(0, secs - 1.5):.2f}:d=1.5,loudnorm=I=-16:TP=-1.5:LRA=11")


def _sound(a: dict) -> dict:
    from .asset_packs import SFX
    from .sfx_gen import CATS
    every = {**{n: v for _, x in CATS.values() for n, v in x.items()}, **SFX}
    want = str(a.get("name") or "")
    name = next((n for n in every if n.lower() == want.lower()), None) or ai_edit.pick(want, every, "sound effect")
    dur, expr = every[name]
    return _encode(["-f", "lavfi", "-t", str(dur), "-i", expr], name, "alimiter=limit=0.9")


# ── scenes ──────────────────────────────────────────────────────────────────
def _here(who: dict, what: str) -> None:
    if who["where"] != "This computer":
        raise Problem(f"Only an AI app on this computer can {what}.")


def _read_scene(a: dict) -> dict:
    sid = str(a["scene"])
    if a.get("versions"):
        return {"scene": sid, "versions": scene_code.versions(sid), "next": "compare: id shows the difference to now; edit_scene with restore: id brings it back."}
    if a.get("compare"):
        return {"scene": sid, **scene_code.compare(sid, str(a["compare"]))}
    if a.get("search"):
        l = scene_code.search(scene_code.texts(scenes._folder(sid)), str(a["search"]), bool(a.get("regex")))
        return {"scene": sid, "found": [f"{x['file']}:{x['line']}: {x['text'].strip()}" for x in l]}
    if a.get("paths") or a.get("lines") or a.get("numbers"):
        got = {p: scenes.read(sid, p)["text"] for p in map(str, a.get("paths") or [a.get("path") or "index.html"])}
        return {"scene": sid, "files": {p: scene_code.numbered(t, a.get("lines")) if a.get("lines") or a.get("numbers") else t for p, t in got.items()}}
    r = scenes.read(sid, str(a.get("path") or ""))
    if not a.get("path"):
        r["fields"] = {x["id"]: x["value"][:80] if isinstance(x["value"], str) else x["value"] for x in scene_link.listed(scenes._folder(sid))}
    return r


def _edit_scene(who: dict, a: dict) -> dict:
    sid = str(a["scene"])
    if a.get("restore"):
        r = scene_code.back(sid, str(a["restore"]), who["app"], str(a.get("path") or ""))
    elif a.get("fields"):
        was = scene_code.texts(scenes._folder(sid))
        scene_link.change(sid, a["fields"], {}, who["app"])
        r = {"scene": sid, "changed": scene_code.diff(was, scene_code.texts(scenes._folder(sid)))}
    else:
        r = scenes.write(a, who["app"], sid)
    if len(r.get("changed") or "") > 4000:
        r["changed"] = r["changed"][:4000] + "\n… (more: read_scene)"
    return r if "next" in r else {**r, **scenes.check(sid)}


def _view_scene(a: dict) -> list:
    m = scenes.get(str(a["scene"]))
    ts = sorted({round(max(0.0, min(float(t), m["seconds"] - 0.04)), 2) for t in (a.get("times") or [])[:12]}) or _spread(m["seconds"], max(1, min(12, int(a.get("count") or 6))))
    got = scenes.frames(m["id"], ts)
    pics = [scenes.on_checks(p) if m["see_through"] else p for _, p in got]
    return [_text({"scene": m["id"], "seconds": m["seconds"], "frames_at": [t for t, _ in got]}), _sheet(pics, [t for t, _ in got]) if len(pics) > 1 else _jpeg(pics[0], 1100)]


def _place_scene(app, who, a: dict) -> dict:
    pr = _project(a)
    m, drawn = scenes.begin(str(a["scene"]), a.get("quality") or "looks")
    how = a.get("as") or ("overlay" if m["see_through"] else "clip")

    def go(q):
        there = [x["id"] for k in ("clips", "overlays") for x in q.get(k) or [] if x.get("media") == m["media"]]
        ids = scenes.swap(q, m)
        if (ids or there) and not a.get("again"):
            return ids or there  # the open editor puts a changed scene in by itself
        if how == "clip":
            s = {"op": "add_clip", "media": m["media"], **({"at": a["start"]} if a.get("start") is not None else {})}
        else:
            s = {"op": "add_overlay", "media": m["media"], "start": a.get("start") or 0, "duration": m["seconds"], "anim": "none", **({"track": a["track"]} if a.get("track") else {}), **({"width": a["width"], "x": a.get("x", 0.5), "y": a.get("y", 0.5)} if a.get("width") else {"fill": True})}
        return ai_edit.step(q, s)
    pr, ids = _change(app, who, pr["id"], f"Scene: {m['name']}", go)
    if not drawn:
        from . import scene_link
        scene_link.later(app, who, m["id"], pr["id"])
    return {"ok": True, "ids": ids, "media": m["media"], **({} if drawn else {"note": "It is on the timeline and shows in the editor now. Its video is made in the background; go on with the next step. view_project, check_film and export_video wait for it."}), **_one_piece(m, how), "timeline": ai_edit.view(pr)}


def _one_piece(m: dict, how: str) -> dict:
    """A long overlay with all the words of the film in it: the person can't move or retype one of them on the timeline."""
    if how != "overlay" or m["seconds"] < 15:
        return {}
    from . import scene_layers
    try:
        words = {x["name"] for x in scene_layers.flat(scene_layers.layers(m["id"])["layers"]) if x["kind"] == "text"}
        said = sum(len(x.get("says") or []) for x in scene_layers.flat(scene_layers.layers(m["id"])["layers"]))
    except (Problem, RuntimeError, OSError):
        return {}
    if len(words) + said < 6:
        return {}
    return {"tip": f"This one scene holds {len(words) + said} different texts, so the person sees one long bar on the timeline. Better: captions with add_captions or add_text, and every card, logo and title as a scene of its own, each on a track with a name (track)."}


def _scene_layers(a: dict) -> dict:
    from . import scene_layers
    sid = str(a["scene"])
    for off, ids in ((True, a.get("hide")), (False, a.get("show"))):
        for x in ids or []:
            scene_layers.switch(sid, str(x), off)
    for x in a.get("move") or []:
        scene_layers.move(sid, str(x.get("layer")), None if x.get("reset") else x, who="AI")
    return scene_layers.layers(sid)


def _versions(a: dict) -> dict:
    sid, out, bad = str(a["scene"]), [], []
    for v in a["versions"][:50]:
        try:
            it = scene_batch.one(sid, str(v.get("name") or ""), v["fields"]) if v.get("fields") else scenes.version(sid, str(v.get("name") or ""), v.get("values") or {})
            out.append(_media(it["id"], it))
        except (Problem, studio.Problem) as e:
            bad.append({"name": v.get("name"), "why": str(e)})
    return {"media": out, **({"not_made": bad} if bad else {})}


def _site(a: dict) -> list:
    from PIL import Image
    info, shot = scenes.capture(str(a["url"]))
    out = [_text(info)]
    if shot:
        with Image.open(shot) as im:
            out.append(_jpeg(im, 1200))
    return out


_look_lock = threading.Lock()
def _view_project(a: dict) -> list:
    pr = _project(a)
    total = studio.duration(pr)
    if total <= 0:
        raise Problem("The timeline is empty.")
    n = max(1, min(12, int(a.get("count") or 6)))
    ts = sorted({round(max(0.0, min(float(t), total - 0.04)), 2) for t in (a.get("times") or [])[:12]}) or _spread(total, n)
    got = _shots(pr, ts)
    pics, at = [p for _, p in got], [t for t, _ in got]
    return [_text({"project": pr["name"], "size": f"{pr['w']}x{pr['h']}", "duration": total, "frames_at": at}), _sheet(pics, at) if len(pics) > 1 else _jpeg(pics[0], 1100)]


def _only(pr: dict, ts: list) -> dict:
    """The film with only what can be seen at these moments. Everything else keeps its place but is not opened, so a long film is looked at as fast as a short one."""
    out = {**pr, "audio": [], "clips": [], "useProxy": True}  # the small copy of a big video is sharp enough to look at
    st = studio.clip_starts(pr["clips"])
    near = {i for i, (s, c) in enumerate(zip(st, pr["clips"])) if any(s - 0.05 <= t <= s + ai_edit.length(c) + 0.05 for t in ts)}
    near |= {i - 1 for i in near if i and any(t <= st[i] + 3 for t in ts)}  # the clip a transition comes from
    for i, c in enumerate(pr["clips"]):
        out["clips"].append(c if i in near or c.get("off") else {**c, "off": True, "gap": True})
    for k in ("texts", "overlays", "adjust"):
        out[k] = [x for x in pr.get(k) or [] if any(x["start"] - 0.05 <= t <= x["start"] + (x.get("dur") or 0) + 0.05 for t in ts)]
    return out


_seen: dict = {}  # frames of films that were looked at, until the film changes


def _shots(pr: dict, ts: list, short: int = 720) -> list[tuple]:
    """Real frames of an edited film: [(seconds, picture)], drawn by the export's own engine. A frame that was already made is not made again."""
    from .engine import stills
    ts = sorted(set(ts))
    keep = {k: v for k, v in pr.items() if k not in ("export", "updated", "marks", "chat", "history", "cover")}
    files = {m: (it.get("path"), it.get("hdr")) for m, it in studio.media().items() if m in studio._used(pr)}
    key = hashlib.sha256(json.dumps([keep, files], sort_keys=True, default=str).encode()).hexdigest()[:20]
    need = [t for t in ts if (key, t, short) not in _seen]
    if need:
        folder = studio.RENDERS / f"{pr['id']}-look-{secrets.token_hex(3)}"
        try:
            studio.composition(_only(pr, need), folder)
            got, said = stills.stills(folder, need, round(pr["w"] * min(1, short / min(pr["w"], pr["h"]))), jpeg=True)
        except (RuntimeError, OSError) as e:
            raise Problem("The frames could not be made: " + str(e)[-300:]) from None
        finally:
            shutil.rmtree(folder, ignore_errors=True)
        with _look_lock:
            for t, im in got:
                _seen[(key, t, short)] = im.convert("RGB")
            while len(_seen) > 96:
                _seen.pop(next(iter(_seen)))
    pics = [(t, _seen[(key, t, short)]) for t in ts if (key, t, short) in _seen]
    if not pics:
        raise Problem("The frames could not be made.")
    return pics


def _check(a: dict) -> list:
    pr = _project(a)
    out, pics = review.film(pr, lambda p, ts: _shots(p, ts, 540), a.get("times"))
    return [_text(out), *([_sheet([p for _, p in pics], [t for t, _ in pics]) if len(pics) > 1 else _jpeg(pics[0][1], 1100)] if pics else [])]


def _timeline(app, a: dict) -> dict:
    """The timeline, with what the person has in front of them, their open notes and their rules."""
    pr = _project(a)
    if a.get("detail") == "code":
        t = film_code.write(pr)
        if a.get("search"):
            return {"found": [f"{x['line']}: {x['text'].strip()}" for x in scene_code.search({"film.json": t}, str(a["search"]))]}
        return scene_code.numbered(t, a.get("lines"))
    todo = [n for n in review.page(pr)["notes"] if not n.get("done")]
    return {**ai_edit.view(pr, a.get("detail") == "full"), **({"person_sees": s} if (s := review.sees(pr)) else {}), **({"open_notes": f"{len(todo)}: read_notes"} if todo else {}), **_rules(app)}


def _rules(app) -> dict:
    r = review.rules(app.cfg)
    return {"the_persons_rules": r} if r else {}


def _show(app, who, a: dict) -> dict:
    pr = _project(a)
    done = bool(a.get("finished"))
    if done and not result(pr["id"]):
        raise Problem("This project has no finished video yet. Use export_video first.")
    url = _link(pr["id"], done)
    if app.hub.clients:  # an open editor follows by itself
        app.hub.emit("studio_open", project=pr["id"], name=pr["name"], by=who["app"], finished=done, note=" ".join(str(a.get("message") or "").split())[:200])
        opened = True
    elif who["where"] == "This computer":
        import webbrowser
        opened = webbrowser.open(url)
    else:
        opened = False
    return {"link": url, "opened": opened, "tell_the_person": f"It is open at {url}. They can change anything by hand, and undo any step."}


def result(pid: str) -> Path | None:
    """The finished file of a project's last export."""
    ex = (studio._read(studio._pp(pid)) or {}).get("export") or {} if re.fullmatch(r"[0-9a-f]{6,16}", pid) else {}
    f = Path(ex.get("output") or "-")
    return f if ex.get("status") == "done" and f.is_file() else None


def _export(app, a: dict, who: dict | None = None) -> dict:
    if a.get("output_dir"):
        _here(who or {}, "choose a folder here")
        studio.out_folder(a["output_dir"])
    pr = _project(a)
    pid = pr["id"]
    said = " ".join(str(a.get("approved_by_person") or "").split())[:200]
    if app.cfg.get("approve") and not said and not review.approved(pr):
        raise Problem("The person wants to approve every video before its final export. show_to_user, then read_notes with wait: 40: they press Approve in the editor, or write what should change. "
                      "If they said yes in the chat, give their words in approved_by_person.")
    fmt, part = a.get("format") or "mp4", None
    if a.get("start") is not None or a.get("end") is not None:
        part = [ai_edit.num(a, "start", 0), ai_edit.num(a, "end", studio.duration(pr))]
        if part[1] - part[0] < 0.2:
            raise Problem("end must be after start.")
    if a.get("see_through") and fmt not in ("webm", "prores", "png", "tiff", "exr"):
        raise Problem("A see-through export is webm, prores, png, tiff or exr.")
    EXPORTS.add(pid)
    studio.export(pid, UID, ADMIN, a.get("quality") or "looks", part, {"fmt": fmt, "res": a.get("resolution") or "project", "fps": a.get("fps") or pr.get("fps", 30), "alpha": bool(a.get("see_through")), "name": a.get("file_name") or ""},
                  aspect=a.get("aspect"), deliver=True, out_dir=a.get("output_dir"))
    while True:
        time.sleep(1)
        ex = (studio._read(studio._pp(pid)) or {}).get("export") or {}
        if ex.get("status") != "running":
            break
    EXPORTS.discard(pid)
    if ex.get("status") != "done":
        raise Problem("The export stopped: " + str(ex.get("error") or ex.get("status")))
    f = Path(ex["output"])
    checked = {"checked": review.finished(f, pr, part, bool(a.get("see_through")), ex.get("health"))}
    names = free_media.credits_of(studio.get(pid, UID, ADMIN))
    return {**checked, **({"credits_for_the_description": names} if names else {}), "file": str(f), "megabytes": round((sum(x.stat().st_size for x in f.rglob("*")) if f.is_dir() else f.stat().st_size) / 1e6, 1), "watch": _link(pid, True), "next": "show_to_user with finished=true opens it."}


EXPORTS: set[str] = set()  # the films an AI app is exporting now
BUSY = {"edit_media": "is working on a file", "find_local_media": "is searching your libraries", "find_free_media": "is searching free media", "get_free_media": "is downloading free media", "follow": "is following something", "cut_cameras": "is cutting the cameras", "dub_captions": "is speaking another language", "view_media": "is looking at a file", "transcript": "is listening", "view_project": "is checking the film", "remove_silence": "is finding the pauses", "add_captions": "is writing captions",
        "keep_subject_in_frame": "is finding the subject", "find_beats": "is finding the beat", "plan_film": "is working on the storyboard", "make_thumbnail": "is making a thumbnail", "make_voice": "is making a voice", "make_music": "is composing music", "make_sound": "is making a sound",
        "read_notes": "is reading your notes", "check_film": "is checking the film", "export_video": "is exporting", "import_media": "is adding files", "make_scene": "is making a scene", "edit_scene": "is changing a scene", "view_scene": "is looking at a scene",
        "place_scene": "is rendering a scene", "make_versions": "is rendering versions", "capture_website": "is looking at a website", "measure_media": "is measuring a video", "match_color": "is matching the colors", "find_blocks": "is choosing a block"}


def call(app, who: dict, name: str, a: dict) -> list:
    """Runs one tool and keeps the person's page locked for as long as the AI app is at work (work.py)."""
    if name in ("show_to_user", "read_notes"):  # done, or waiting for the person
        try:
            return _call(app, who, name, a)
        finally:
            work.free(who["app"])
    text = str(a.get("summary") or "") if isinstance(a, dict) and name in ("edit_project", "create_project") else ""
    ok = not safety.halted() and connect.allowed(app.cfg, who["app"])
    on = ok and name in NAMES and work.begin(app.hub, who["app"], " ".join(text.split())[:120] or BUSY.get(name, ""), str(a.get("project") or ("new" if name == "create_project" else ""))[:20] if isinstance(a, dict) else "", name not in READ and name != "answer_note")
    try:
        return _call(app, who, name, a)
    finally:
        if on:
            work.end(who["app"])


def _call(app, who: dict, name: str, a: dict) -> list:
    """One tool, giving MCP content. Errors meant for the AI are Problem."""
    if name not in NAMES:
        raise Problem(f"Unknown tool “{str(name)[:40]}”.")
    if not isinstance(a, dict):
        raise Problem("The arguments must be an object.")
    if name == "guide":
        r = review.rules(app.cfg)
        return [_text(GUIDE + "\n\n" + recipes.text(a.get("film")) + (f"\n\nThe person's own rules, for every video:\n{r}" if r else "") + ("\n\nThe person approves each video before its final export: export_video waits for that." if app.cfg.get("approve") else ""))]
    if safety.halted():
        raise Problem("The person has paused AI access in Fulato Studio. Do nothing more, and tell them they can switch it on again on the Connect AI page.")
    if not connect.allowed(app.cfg, who["app"]):
        raise Problem("The person has switched off this app's access in Fulato Studio (Connect AI page).")
    extra = set(a) - set(NAMES[name]["inputSchema"]["properties"])
    missing = [k for k in NAMES[name]["inputSchema"]["required"] if a.get(k) in (None, "")]
    if extra or missing:
        raise Problem(" ".join([f"Missing: {', '.join(missing)}."] * bool(missing) + [f"Unknown: {', '.join(sorted(extra))}. This tool takes: {', '.join(NAMES[name]['inputSchema']['properties'])}."] * bool(extra)))
    if name == "wait_for":
        j = _jobs.get(str(a["job"]))
        if not j:
            raise Problem("That job is not known any more.")
        return _await(j)
    quick = {
        "options": lambda: _options(a),
        "list_projects": lambda: {"projects": [{k: p.get(k) for k in ("id", "name", "w", "h", "updated")} | {"seconds": round(p.get("duration") or p.get("dur") or 0, 1)} for p in studio.projects(UID, ADMIN)][:100]},
        "create_project": lambda: _create(app, who, a),
        "get_project": lambda: _timeline(app, a),
        "answer_note": lambda: _answer(app, a),
        "list_media": lambda: {"media": [_media(k, it) for k, it in reversed(studio.media().items()) if str(a.get("search") or "").lower() in it["name"].lower()][:200]},
        "edit_project": lambda: _edit(app, who, a),
        "undo": lambda: undo(app, who, _project(a)["id"]),
        "show_to_user": lambda: _show(app, who, a),
        "save_look": lambda: _save_look(a),
        "scene_guide": lambda: scenes.guide(str(a.get("topic") or "")),
        "list_scenes": lambda: {"scenes": [{"scene": m["id"], **{k: m.get(k) for k in ("name", "w", "h", "seconds", "see_through", "media")}} for m in scenes.every()][:100]},
        "read_scene": lambda: _read_scene(a),
        "scene_layers": lambda: _scene_layers(a),
    }
    if name == "make_scene" and a.get("folder"):
        _here(who, "open folders here")
    if name == "capture_website":
        _here(who, "open websites here")
    if name == "find_local_media":
        _here(who, "look into the person's folders")
    if name in quick:
        return [_text(quick[name]()), *_heard(who, name, a)]
    slow = {
        "import_media": lambda: _import(a, who), "view_media": lambda: _view_media(a), "transcript": lambda: _transcript(a), "remove_silence": lambda: _silence(app, who, a),
        "add_captions": lambda: _captions(app, who, a), "keep_subject_in_frame": lambda: _reframe(app, who, a), "plan_film": lambda: _plan(app, who, a), "make_thumbnail": lambda: _thumbnail(a), "find_beats": lambda: studio_ai.beats_of(ai_edit.media_id(a["media"])),
        "find_free_media": lambda: free_media.search(UID, a), "find_local_media": lambda: libraries.find(UID, str(a.get("search") or ""), ai_edit.pick(a["kind"], libraries.ASKED, "kind") if a.get("kind") else "", str(a.get("library") or ""), int(a.get("count") or 20), int(a.get("page") or 1)), "get_free_media": lambda: _free(a), "make_voice": lambda: _voice(a), "make_music": lambda: _music(a), "make_sound": lambda: _sound(a), "view_project": lambda: _view_project(a), "export_video": lambda: _export(app, a, who),
        "read_notes": lambda: review.read(_project(a), who["app"], a.get("wait") or 0), "check_film": lambda: _check(a),
        "match_color": lambda: _match(app, who, a), "edit_media": lambda: ai_more.work(a), "follow": lambda: _deep(app, who, a, "Made it follow", ai_more.follow(_project(a), a)), "cut_cameras": lambda: _deep(app, who, a, "Cut the cameras", ai_more.cameras(_project(a), a)),
        "dub_captions": lambda: _deep(app, who, a, f"Dubbed into {a['language']}", ai_more.dub(getattr(app, "assistant", None), _project(a), a)),
        "find_blocks": lambda: scenes.find(a.get("search"), int(a.get("count") or 12)), "make_scene": lambda: scenes.write(a, who["app"]), "edit_scene": lambda: _edit_scene(who, a),
        "view_scene": lambda: _view_scene(a), "place_scene": lambda: _place_scene(app, who, a), "make_versions": lambda: _versions(a), "capture_website": lambda: _site(a), "measure_media": lambda: scenes.measure(ai_edit.media_id(a["media"]), {**a, **({"against": ai_edit.media_id(a["against"])} if a.get("against") else {})}),
    }

    for k in ("media", "against"):  # close work on HDR footage needs its large copy in normal colors
        if name in ("edit_media", "measure_media", "make_scene", "edit_scene", "cut_cameras"):
            for x in a.get(k) if isinstance(a.get(k), list) else [a[k]] if a.get(k) else []:
                try:
                    studio.ensure_sdr(ai_edit.media_id(x))
                except Problem:
                    pass  # the tool itself says what is wrong

    def run():
        app.hub.emit("studio_busy", project=str(a.get("project") or ""), by=who["app"], text=BUSY[name], tool=name, on=True)
        try:
            r = slow[name]()
            return r if isinstance(r, list) else [_text(r)]
        finally:
            app.hub.emit("studio_busy", project=str(a.get("project") or ""), by=who["app"], text="", on=False)
    return [*_await(_job(run, name)), *_heard(who, name, a)]


def _heard(who: dict, name: str, a: dict) -> list:
    """A note the person wrote while the AI was at work reaches it with its next answer."""
    if name in ("read_notes", "answer_note") or not re.fullmatch(r"[0-9a-f]{6,16}", str(a.get("project") or "")):
        return []
    try:
        new = review.unseen(studio.get(a["project"], UID, ADMIN), who["app"])
    except KNOWN:
        return []
    return [_text({"new_notes_from_the_person": new, "next": "Do these too, then answer_note."})] if new else []


def _answer(app, a: dict) -> dict:
    pr = _project(a)
    r = review.answer(pr, str(a["note"]), a["did"], a.get("done") is not False)
    app.hub.emit("studio_notes", project=pr["id"])
    return r


def _create(app, who, a: dict) -> dict:
    mids = [ai_edit.media_id(x) for x in a.get("media") or []]
    pr = studio.create(UID, str(a.get("name") or ""), ai_edit.pick(a.get("aspect"), studio.SIZES, "shape"), mids)
    connect.seen(who["app"], who["where"], f"{pr['name']}: Created")
    work.on_film(who["app"], pr["id"])
    app.hub.emit("studio_new", project=pr["id"], by=who["app"])
    return {"link": _link(pr["id"]), "timeline": ai_edit.view(pr), **_rules(app)}


def _edit(app, who, a: dict) -> dict:
    steps = a["steps"]
    if not isinstance(steps, list) or not 0 < len(steps) <= 200:
        raise Problem("steps is a list of 1 to 200 steps.")
    log, fixed = [], []
    for s in steps:  # listening takes a moment: it is done before the project is held
        if isinstance(s, dict):
            s.pop("_made", None)
            s.pop("_said", None)
        if isinstance(s, dict) and s.get("op") == "cut_to_beats":
            now = _project(a)
            if now.get("audio"):
                studio_ai.beats_of(ai_edit.media_id(s["media"]) if s.get("media") else beatcut.song(now))

    def go(q, ahead=False):
        ids = []
        for i, s in enumerate(steps):
            try:
                if ahead and isinstance(s, dict) and s.get("op") == "compound":
                    s["_made"] = studio.film_of(q, ai_edit._ids(s), UID, str(s.get("name") or ""))
                got = ai_edit.step(q, s)
            except (Problem, studio.Problem) as e:
                raise Problem(f"Step {i + 1} ({(s or {}).get('op') if isinstance(s, dict) else '?'}): {e} Nothing was changed.") from None
            except (TypeError, ValueError, KeyError, IndexError, AttributeError) as e:
                raise Problem(f"Step {i + 1} has a value that does not fit ({type(e).__name__}: {str(e)[:80]}). Nothing was changed.") from None
            if not ahead:
                log.append(got[:20])
            ids += got
        if ahead:
            return ids
        fixed.extend(ai_edit.untangle(q, set(ids) | {str(i) for s in steps if isinstance(s, dict) for i in [s.get("id"), *(s.get("ids") or [])] if i}))
        return ids
    if any(isinstance(s, dict) and s.get("op") == "compound" for s in steps):  # the video of a compound clip is made first, on a copy of the project
        go(json.loads(json.dumps(_project(a))), True)
    pr, _ = _change(app, who, _project(a)["id"], a["summary"], go)
    for s in steps:
        if isinstance(s, dict):
            s.pop("_made", None)
    lost = [*ai_more.unused(pr, steps), *(x for s in steps if isinstance(s, dict) for x in s.pop("_said", []))]
    return {"ok": True, "ids_by_step": log, **({"texts_kept_apart": fixed} if fixed else {}), **({"outside_the_range": far, "why_changed": "These values do not exist on the slider, so the nearest end was used. Tell the person, or set a value inside the range."} if (far := ai_edit.outside(steps)) else {}), **({"not_used": lost, "why": "These settings are not known there or were outside their limits: options kind=settings."} if lost else {}), "timeline": ai_edit.view(pr)}


def _match(app, who, a: dict) -> dict:
    pr, ref = _project(a), str(a["reference_path"])
    if ref not in studio.media():
        _here(who, "open files of My Libraries")
    ids = [str(x) for x in a.get("target_ids") or []] or [c["id"] for c in pr["clips"]]
    if not ids:
        raise Problem("There is no clip in this film yet.")
    part = a.get("part")
    if part is not None and not (isinstance(part, list) and len(part) == 2 and all(isinstance(x, (int, float)) for x in part)):
        raise Problem("part is [start, end] in seconds.")
    done, said = looks.match(pr, ids, looks.source(UID, ADMIN, ref), ai_edit.num(a, "strength", 1), part)

    def go(p):
        for x in [*p["clips"], *p["overlays"]]:
            if x["id"] in done:
                x["look"] = done[x["id"]]
        return ids
    nodes = [x["id"] for x in [*pr["clips"], *pr["overlays"]] if x["id"] in done and (x.get("gfx") or {}).get("n")]
    return _deep(app, who, a, "Matched the colors", (go, {"matched": said, "how_to_read": "0 to 100. difference: before and after; 1 is just about seen", **({"note": f"{', '.join(nodes)}: effects and color nodes on it still work on top of this grade."} if nodes else {})}))


def _save_look(a: dict) -> dict:
    pr = _project(a)
    x = next((x for x in [*pr["clips"], *pr["overlays"]] if x["id"] == str(a["id"])), None)
    if not x:
        raise Problem("There is no clip or overlay with this id.")
    one = looks.save(UID, str(a["name"]), x.get("look"), x.get("gfx"))
    return {"saved": one["name"], "use": f"edit_project, set, grade: “{one['name']}”"}


def _deep(app, who, a: dict, label: str, got: tuple) -> dict:
    go, out = got
    if not go:
        return out
    pr, ids = _change(app, who, _project(a)["id"], label, go)
    return {**out, "ids": ids[:60], "timeline": ai_edit.view(pr)}
