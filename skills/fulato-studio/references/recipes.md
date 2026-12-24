# Recipes

Times and amounts are starting points. Look at the result and adjust.

## Talking head to a vertical short

1. `import_media`, `transcript`, `view_media`.
2. `create_project` with aspect `9:16`. Pick the strongest 20 to 45 seconds from the transcript and add only those parts with `add_clip` (`in`, `out`).
3. `remove_silence`.
4. `keep_subject_in_frame` when the source is wider than it is tall.
5. `add_captions` with 3 words at a time, y 0.72 to 0.78. Correct names.
6. A title for the first 2 seconds that says what the viewer gets, y 0.18 to 0.25.
7. One or two `zoom` steps on the key lines, to 1.12.
8. `make_music` as long as the film, `add_audio` with volume 0.25, `duck` 14, `fade_out` 1.5.
9. `project` with loudness -14. `view_project`, fix, `show_to_user`.

## Short from a long recording

1. `transcript` of the whole file. List the three best moments with their times and let the user choose, unless they told you to decide.
2. Make one project for each moment and use the recipe above.

## Podcast clip

1. Keep both sides of the exchange: question, answer, reaction.
2. Captions with 5 to 7 words, no zooms, a small `add_text` with the names for the first 4 seconds.
3. No music under the talk, or very quiet (0.1).

## Product or place, without speech

1. `view_media` on every clip. Choose the sharpest 2 to 4 seconds of each.
2. `make_music`, then `find_beats`. Put the cuts on beats: every 2 or 4 beats, faster near the end.
3. Order: wide, medium, detail, wide.
4. One grade on all clips, `motion` zoom-in only on still pictures.
5. Few titles: the name at the start, the call to action for the last 3 seconds.

## Tidy up what the user has open

1. `list_projects`, then `get_project` with the newest one.
2. `view_project` with 8 to 12 times across the film.
3. Tell the user in two or three sentences what you would change. When they asked you to go ahead, do it in small groups so that each can be undone alone.

## Launch or product film (no footage needed)

1. `capture_website` with the product's address if it has one. Write the film in one sentence: who it is for, what changes for them.
2. Plan 5 to 8 scenes of 2 to 5 seconds: a hook, the problem, the product appearing, two or three things it does, the name and address.
3. `scene_guide` topics `launch`, `motion`, `look`. Search `find_blocks` for phone or app screens, a title and a logo ending.
4. `make_voice` first if there is a voice-over, and time the scenes to it. Then `make_music`, and `make_sound` for the moments that land.
5. Place the scenes in order, check every join with `view_project`, and end on a frame that holds for at least a second.

## Explainer (2D)

1. Write the script first, about 2.3 words a second. One idea in each scene.
2. `make_voice`, then `transcript` of that voice with `words: true`: things appear when they are named.
3. Draw with simple shapes in one style. The same thing looks the same in every scene.
4. Captions only if it will be watched without sound.

## Data story

1. Use the user's numbers exactly. Say in the picture where they come from.
2. `find_blocks` for `chart`, `bar chart race`, `map` or `counter`, and fill in the values.
3. One message for each chart, written as its title: "Sales doubled in two years", not "Sales".

## Graphics on top of an interview

1. Edit the talk first, with cuts and captions finished.
2. Make each name tag, list or number card as a scene with `see_through: true` and `place_scene` it as an overlay at the word it belongs to.
3. Keep them off the face and off the captions, and gone before the next cut.

## A video like this one

1. `import_media` the example, then `measure_media` with `cuts`, `changes`, `look` and `sound`, and `view_media` at every cut.
2. Write down for each shot: how long it is, what kind of picture it is, how it moves, what is heard. Show the user that list when the film is long.
3. Build the same rhythm with the user's own footage, words and colors. Leave out the example's people, logos, music and text.
4. Compare: `view_project` at the same moments as step 1.

## Bringing a video project written in React

1. Copy the component into `scene.tsx` and its helpers beside it. Change imports from the old library to `fulato`: the frame, interpolate, spring, Sequence and Series parts have the same names.
2. Take the size, fps and length from the old project's settings and give them to `make_scene`.
3. Move video and sound elements to `index.html` or, better, to the timeline, where the user can edit them.
4. Look at the same frames in both versions.

## Podcast or concert from several cameras

1. `cut_cameras` with all files, and `wide` when one camera shows everyone. For music give `every`, a length that fits the beat from `find_beats`.
2. `view_project` at 8 or more times. A wrong angle is a `set` on that clip.
3. Then `remove_silence` for talk, `add_captions`, name tags as see-through scenes.
