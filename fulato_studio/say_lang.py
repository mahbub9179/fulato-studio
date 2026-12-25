"""Which language a short text is in, so that the right voice reads it. By its letters first; Latin letters by the small words every language uses all the time."""
from __future__ import annotations

import re

SPOKEN = {"en": "English", "es": "Spanish", "fr": "French", "hi": "Hindi", "it": "Italian", "pt": "Portuguese", "bn": "Bengali"}
NAMES = {**SPOKEN, "de": "German", "nl": "Dutch", "pl": "Polish", "tr": "Turkish", "id": "Indonesian", "sv": "Swedish", "vi": "Vietnamese", "ro": "Romanian", "ar": "Arabic", "ja": "Japanese", "ko": "Korean",
         "zh": "Chinese", "ru": "Russian", "th": "Thai", "ta": "Tamil", "te": "Telugu", "gu": "Gujarati", "pa": "Punjabi", "el": "Greek", "he": "Hebrew", "kn": "Kannada", "ml": "Malayalam", "ur": "Urdu", "fa": "Persian", "ps": "Pashto"}
SMALL = {k: set(v.split()) for k, v in {
    "en": "the and is are was were of to in that it for with you this have not be on we they my your what how from at as an will can do our when more all just i a so but if",
    "es": "el la los las de que y en un una es por con para no se lo como más pero su mi del al esto este esta hola qué cómo muy hoy son está todo nos tu yo cuando porque",
    "fr": "le la les de des du et est un une que qui en dans pour pas ne sur avec ce cette je tu il elle nous vous ils sont au aux mais plus bonjour c'est j'ai d'un très tout mon votre comment",
    "it": "il lo la gli le di che e è un una in per con non si del della dei sono come più ma questo questa ciao io noi mio tuo molto oggi al alla nel perché quando ho",
    "pt": "o a os as de que e é um uma em para com não se do da dos das no na por mais como mas eu você nós meu seu este esta isso olá muito hoje são está quando ao pelo",
    "de": "der die das und ist nicht ein eine zu den dem von mit auf für im sich es wir ich sie du wie auch aber hallo heute sind war haben mein sehr noch wenn",
    "nl": "de het een en van is niet dat in te op voor met zijn je ik wij hallo vandaag maar ook als deze mijn naar heel",
    "pl": "i w na nie się jest to że do z jak ale dla o co cześć dzisiaj są był moje bardzo tylko od przez",
    "tr": "ve bir bu için de da ile çok ne ama gibi merhaba bugün değil var ben sen daha en kadar",
    "id": "yang dan di ini itu dengan untuk dari tidak ada adalah saya kami kita akan halo hari ke pada juga",
    "sv": "och är det att en ett som på för med inte jag vi du hej idag av den har till men",
    "vi": "là và của có không một các này cho với người tôi được trong những xin chào",
    "ro": "și este nu un o de la în cu pe care mai pentru sunt din bună astăzi foarte ce",
}.items()}
# letters that only some of these languages use
SIGNS = (("ñ¿¡", "es"), ("ãõ", "pt"), ("ß", "de"), ("łżśźćńęą", "pl"), ("ğış", "tr"), ("œ", "fr"), ("ășț", "ro"), ("ơưđạảấầậắặẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ", "vi"))


def guess(text: str) -> str:
    """The code of the language. Too little to tell means English."""
    from .voice_out import text_lang
    code = text_lang(text)
    if code != "en":
        return code
    t = text.lower().replace("\u2019", "'")
    words = re.findall(r"[^\W\d_]+(?:'[^\W\d_]+)?", t)
    points = {k: sum(w in v for w in words) for k, v in SMALL.items()}
    for w in words:  # l'eau, dell'arte
        if re.match(r"(?:l|d|qu|j|n|s|c|m|t)'", w):
            points["fr"] += 1
        if re.match(r"(?:l|un|dell|all|nell|dall|sull|quest|c)'", w):
            points["it"] += 1
    for letters, k in SIGNS:
        points[k] += 2 * any(c in t for c in letters)
    best = max(points, key=lambda k: (points[k], k == "en"))
    return best if points[best] > points["en"] else "en"
