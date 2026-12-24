"""How a good film of each kind is made, for the AI apps: read with guide {"film": "vlog"}."""

RULES = """How to make it look made by an editor, not by a program:
- No plain text, ever. Titles use a design (options text_designs, by group: vlog, game, sport, news, business, wedding, faith, horror, retro, 3D, neon, handwritten) or a scene. Take one family for the whole film, and at most two designs from it.
- Say less on screen: 2 to 6 words in a title, one idea at a time, 1 to 3 seconds. One text never lies over another, over a face, or over burned-in words of the footage.
- Search before you draw: find_blocks has more than 450 moving graphics (titles, names, charts, maps, phones, 3D, transitions, overlays). Change its words, colors and length to fit the film. Nothing fits: write a scene of your own.
- Never the same entrance, transition or sound twice in a row. Most cuts need no transition at all: keep them for a change of place or time.
- Every picture earns its place: cut on the action or on the beat, take out what repeats, never cut inside a word (transcript with words: true).
- Something new every 2 to 4 seconds in a short film: another angle, a push in, a graphic, B-roll, a word that lands. Let a strong moment breathe.
- Sound does half of the work: music under everything (duck 12 to 15 under speech), a sound on what moves, room tone or ambience under quiet parts, one second of silence before the big moment. find_free_media has real music and sounds, make_music and make_sound compose new ones.
- Color: correct first (exposure, white balance), then one look for the whole film. Skin stays natural, blacks stay black, nothing milky.
- Cut a person out only from a sharp, still moment with clear light and hair that stands free of the background; look at the edge with view_media. A ragged edge gets a thick outline or a blur behind it, or is not used.
- Look at every title and every cut with view_project, at its middle and near its end. Then check_film. Then change what you would not show a friend."""

FILMS = {
    "vlog": ("Vlog", """1. First 3 seconds: the funniest or strongest moment, then a title design of the vlog group (day-one, tape, splash, sun).
2. Watch everything (transcript, view_media) and write a story of 5 to 9 beats: plan, way there, problem, best moments, end. Take the best 20 to 30 percent.
3. Captions in one design (cap-pop, cap-pill, cap-focus), 2 to 4 words at once, y about 0.74.
4. Names and places the first time only: the place design, or a block from find_blocks "lower third".
5. Jokes: zoom onto the face, a freeze, a short sound, a sticker or bubble design (talk, boom, oops). One joke, one effect.
6. Music changes with the mood, two or three tracks. Real sound of the place stays, quietly.
7. End: one line that closes the story and a question for the comments, under 4 seconds."""),
    "reel": ("Reel or Short", """1. 9:16, 15 to 45 seconds. The first second shows the result or asks the question, with a big design (power, shout, stack, boom).
2. No greeting, no logo at the start. Cut all pauses (remove_silence), then tighten by hand.
3. Something changes every 1.5 to 2.5 seconds: push in 1.08 to 1.2, B-roll with fill: true, a graphic, a word.
4. Captions from the first word (cap-pop, cap-green, cap-yellow-box, cap-one). y between 0.62 and 0.76, clear of the app's own buttons.
5. The last picture leads into the first, so that it loops."""),
    "talk": ("Podcast or interview", """1. Several cameras: cut_cameras. One camera: two framings of it (whole, and 1.15 closer) that change with the thought, not with the clock.
2. Clean the voice (denoise, loudness -16), cut long pauses, keep the breath before an important sentence.
3. Each person's name once, when they first speak: find_blocks "lower third".
4. Quiet captions (cap-clean, cap-focus, cap-bar). A sentence worth remembering gets the quote design on its own.
5. For social clips: find 30 to 60 seconds that stand alone, start with the answer, put the question on screen."""),
    "ad": ("Ad or product film", """1. One promise in the first 3 seconds, said in a picture: the problem, or the product doing its one thing.
2. 15 to 30 seconds: problem, product, proof, offer. One idea per shot.
3. The brand's colors and letters everywhere (capture_website reads them from its site). Business designs: brand, number, offer, price, review.
4. Phones and screens: find_blocks "phone", "app showcase", "cursor". Numbers: "chart", "counter".
5. Only claims, prices and reviews the person gave you. Nothing invented.
6. Last 3 seconds: logo, offer, one thing to do."""),
    "explainer": ("Explainer or lesson", """1. Start with the question the viewer has. Then a map of the answer in three parts.
2. make_voice or the person's voice first: it sets the time. Then a picture for every sentence.
3. Draw it: scenes with charts, maps, lines that grow, labels that point. Keep one background, one accent color, two sizes of letters.
4. Show a thing when it is said, not before. Old things step back (dim, smaller) when a new one comes.
5. Repeat the answer in one picture at the end."""),
    "gaming": ("Gaming", """1. Open with the best play, stop it just before it is decided, then the title (level, boss, glitch, victory).
2. Speed: walks and waits at 2 to 4 times, the decisive second at 0.4, with a zoom onto the place that matters.
3. Text at the moment of the hit: headshot, victory, loot. Short: 0.6 to 1.2 seconds.
4. Impact sounds and a small shake on hits, a riser before them, silence for a fail.
5. Face camera large for reactions, small and round in a corner otherwise. Cover nothing the player needs: map, health, score."""),
    "news": ("News or report", """1. The fact in the first sentence, on screen with breaking or lower, 4 to 6 words.
2. Order: what, where, who, why it matters, what comes next. Dates and places on maps (find_blocks "map").
3. Sober: hard cuts, one design family (breaking, lower, ticker, fact), little movement, a quiet bed of music.
4. Numbers as a chart, with the source in small letters. Words of others with the quote design and their name.
5. Say only what the person's material says."""),
    "cinema": ("Trailer or short film", """1. Three acts: the world, the trouble, the storm. Pictures become shorter, sound becomes larger.
2. Titles alone on black or over a wide shot: epic, trailer, gold-foil, noir, space. Few words, long fades.
3. One look for all shots (options grades), bars of 2.39:1 only when faces stay free.
4. Hits, risers and drones: a hit on the cut to black, then a breath of silence, then the title.
5. The last picture asks a question."""),
    "wedding": ("Wedding or memory", """1. Slow and warm: shots of 3 to 6 seconds, dissolves only between chapters, speed 0.5 for looks and hands.
2. Names and date with wedding, rose, invite or silk. Nothing blinks or shakes.
3. Vows and wishes carry the film: put the voice under the pictures of the day.
4. One song that grows, cut on its phrases (find_beats), the kiss or the entrance at its peak.
5. Skin tones soft and true, highlights kept, light a little warm."""),
    "sport": ("Sport or training", """1. The best moment first, from two angles, the second one slow.
2. Cut on the beat, on contact, on landing. Names: goal, versus, energy, champion. Score with score.
3. Whooshes on fast moves, crowd under everything, a hit on contact.
4. For training: one exercise per part, its name and count on screen, the form shown whole once before any close view."""),
    "faith": ("Faith and festivals", """1. Calm and respectful: no jokes, no memes, no fast effects. Designs: noor, crescent, prayer, lamp, festival.
2. Holy words are quoted only as the person gave them, whole, readable, never covered or cut, and never as decoration.
3. Voice alone or a soft bed, only where the person wants music at all: ask when it is not clear.
4. Slow pushes, light, architecture, hands, nature. Gold, white, deep green or blue."""),
}


def text(film: str = "") -> str:
    film = str(film or "").strip().lower()
    if film in FILMS:
        name, steps = FILMS[film]
        return f"{name}\n{steps}\n\n{RULES}"
    return RULES + "\n\nA plan for one kind of film: guide with film: " + ", ".join(FILMS) + "."
