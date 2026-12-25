# Privacy and internet use

The studio runs on your computer and answers only your computer. It has no account and sends no usage statistics.

MediaPipe, the library by Google that finds faces, reports its own use to Google and offers no switch for that. On Windows the studio blocks these reports, and a test watches that none gets out. On macOS and Linux we have not been able to check it: there the library may still tell Google that it was used. Block `play.googleapis.com` if you don't want that.

## What stays here

Your videos, projects, captions, transcripts, voices, settings and keys. Cutting, listening, speaking, music, effects, color and export all work on your computer.

## What your AI app gets

An AI app works through its own service. It receives what it asks the studio for: names of files, the timeline, transcripts and still frames. It does not get your video files from the studio. What the AI company does with that is in its own terms.

You can see what is being done at the top of the page, stop it, pause all AI apps, or use the studio without any.

## When the studio goes online

| When | What is loaded | From |
| --- | --- | --- |
| Setup | Packages, the browser that draws films, face models | PyPI, npm, GitHub, Google |
| The first captions, or the first check of a film with speech | The speech model | Hugging Face |
| The first voice made from text | The speaking voices | GitHub |
| You or your AI search free media | Your search words are sent, files you choose are loaded | Openverse and Wikimedia Commons; Pexels and Pixabay only with your own free key |
| You add a font by name | That font | Google Fonts |
| You add a sticker pack | That pack | GitHub |
| You install an add-on pack from an address | That pack | GitHub, or the address you gave |
| You add your own ElevenLabs or OpenAI key and choose one of its voices | The text to speak, and your key | ElevenLabs or OpenAI, whichever voice you chose. Without a key nothing is ever sent there |
| You use an AI repair for the first time | Its model | Hugging Face, Meta |
| A scene uses a library from the web | That library | The address in the scene |
| Your AI captures a website | That page | The page you named |
| You set up a message for when an export is done | The message you wrote is sent | Discord, Slack or Telegram, whichever you chose |
| Once a day while the studio runs, and when you press **Check for Updates Now** (or use `fulato update`) | The number and checksum of the newest release, and the release itself when it is newer. Nothing about you or your projects is sent; GitHub sees your internet address, as with every download. You can switch it off in the same window | GitHub |
| You open **Help > How Many People Use It**, and once a day after that | The public counters of this project | GitHub |

After setup, and once the speech model and the voices you use are there, you can edit, caption and export without the internet.

## How we know how many people use it

GitHub counts how often a file of a release was loaded, and shows that number to everybody. Every studio looks for a new version once a day, so the count of that small file says about how many studios were used. It is only a number: nothing is sent for it, and it has no names, addresses or computers in it. Switch updates off, and your studio is not in it. You see the same numbers as we do under **Help > How Many People Use It**.

## Other devices

Off until you turn them on. A phone or a second computer in your own network then needs a pairing code, and the connection is encrypted with a certificate made on your computer. You can remove a device at any time.

## Drafts for others

A draft that you make for somebody else stays on this computer until you send it. A review link opens one draft and nothing else, ends after seven days or when you end it, and reaches no further than your own network. See [notes and approval](review.md).

## Something missing?

If you see the studio connect to a place that is not in this list, that is a mistake. Please [open an issue](https://github.com/mahbub9179/fulato-studio/issues/new/choose).
