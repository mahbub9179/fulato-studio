Pictures that move with sound.

- make_scene with media: [sound id] writes assets/<file>.levels.js. After loading it, window.fulatoSound["<file>"] tells the loudness and eight bands, 30 times a second; in React use useSound(file).
- measure_media with what: sound gives the beats, the hits and the silences in seconds. Put cuts, titles and flashes on beats, the big change on the first beat of a part.
- A picture is felt to be on the beat when it arrives 0.03 to 0.05 s before it.
- Do not move everything with the loudness. One thing pulses, the rest keeps time.
- With a voice: a word appears when it is said, or up to 0.1 s before. transcript in the project gives the time of every word.
- Sounds for whooshes and clicks are placed in the project, not in the scene. The person can then change them.
