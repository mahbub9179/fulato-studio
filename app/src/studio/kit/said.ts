/** Words the tools look for: emoji that fit a word, words that make people stay, small words that say nothing, and words to bleep. */
const E = (s: string) => s.trim().split('\n').flatMap((l) => { const [e, w] = l.trim().split(' ', 2), rest = l.trim().slice(e.length + 1); return w ? rest.split(',').map((x) => [x.trim(), e] as [string, string]) : [] })
export const EMOJI = new Map<string, string>(E(`
🔥 fire,hot,amazing,awesome,trending,viral,\u0986\u0997\u09c1\u09a8,\u09ad\u09be\u0987\u09b0\u09be\u09b2,दमदार
💰 money,cash,rich,income,profit,salary,taka,dollar,dollars,\u099f\u09be\u0995\u09be,\u0986\u09af\u09bc,\u09b2\u09be\u09ad,पैसा
📈 grow,growth,increase,success,sales,\u09ac\u09c3\u09a6\u09cd\u09a7\u09bf,\u09b8\u09ab\u09b2,सफलता
📉 loss,drop,decrease,fall,\u0995\u09cd\u09b7\u09a4\u09bf
❤️ love,heart,\u09ad\u09be\u09b2\u09cb\u09ac\u09be\u09b8\u09be,\u09b9\u09c3\u09a6\u09af\u09bc,प्यार
😂 funny,laugh,joke,lol,\u09b9\u09be\u09b8\u09bf,\u09ae\u099c\u09be
😱 shocking,shocked,scary,unbelievable,\u09ad\u09af\u09bc,\u0985\u09ac\u09be\u0995
🤔 think,why,question,wonder,\u09ad\u09be\u09ac\u09c1\u09a8,\u0995\u09c7\u09a8,\u09aa\u09cd\u09b0\u09b6\u09cd\u09a8
💡 idea,tip,trick,learn,secret,\u0986\u0987\u09a1\u09bf\u09af\u09bc\u09be,\u099f\u09bf\u09aa\u09b8,\u0995\u09cc\u09b6\u09b2,\u09b6\u09bf\u0996\u09c1\u09a8
⚠️ warning,danger,careful,mistake,mistakes,\u09b8\u09be\u09ac\u09a7\u09be\u09a8,\u09ad\u09c1\u09b2,\u09ac\u09bf\u09aa\u09a6
✅ yes,done,correct,right,easy,\u09a0\u09bf\u0995,\u09b8\u09b9\u099c
❌ no,never,wrong,stop,\u09a8\u09be,\u0995\u0996\u09a8\u09cb
⏰ time,minute,minutes,hour,hours,today,deadline,\u09b8\u09ae\u09af\u09bc,\u09ae\u09bf\u09a8\u09bf\u099f,\u0998\u09a3\u09cd\u099f\u09be,\u0986\u099c
🚀 start,launch,fast,speed,boost,\u09b6\u09c1\u09b0\u09c1,\u09a6\u09cd\u09b0\u09c1\u09a4
🎯 goal,target,focus,\u09b2\u0995\u09cd\u09b7\u09cd\u09af
🏆 win,winner,best,champion,\u099c\u09af\u09bc,\u09b8\u09c7\u09b0\u09be
💪 strong,power,work,gym,workout,\u09b6\u0995\u09cd\u09a4\u09bf,\u0995\u09be\u099c
🎉 party,celebrate,birthday,congratulations,\u0989\u09ce\u09b8\u09ac,\u099c\u09a8\u09cd\u09ae\u09a6\u09bf\u09a8,\u0985\u09ad\u09bf\u09a8\u09a8\u09cd\u09a6\u09a8
📱 phone,mobile,app,\u09ab\u09cb\u09a8,\u09ae\u09cb\u09ac\u09be\u0987\u09b2,\u0985\u09cd\u09af\u09be\u09aa
💻 computer,laptop,code,software,website,\u0995\u09ae\u09cd\u09aa\u09bf\u0989\u099f\u09be\u09b0,\u09b2\u09cd\u09af\u09be\u09aa\u099f\u09aa
🎥 video,camera,film,movie,\u09ad\u09bf\u09a1\u09bf\u0993,\u0995\u09cd\u09af\u09be\u09ae\u09c7\u09b0\u09be
🎵 music,song,sing,\u0997\u09be\u09a8
🍕 pizza
🍔 burger,food,eat,\u0996\u09be\u09ac\u09be\u09b0,\u0996\u09be\u0993\u09af\u09bc\u09be
☕ coffee,tea,\u099a\u09be,\u0995\u09ab\u09bf
🏠 home,house,\u09ac\u09be\u09a1\u09bc\u09bf,\u0998\u09b0
🚗 car,drive,\u0997\u09be\u09a1\u09bc\u09bf
✈️ travel,flight,trip,fly,\u09ad\u09cd\u09b0\u09ae\u09a3
🌍 world,earth,country,\u09aa\u09c3\u09a5\u09bf\u09ac\u09c0,\u09a6\u09c7\u09b6
🌙 night,sleep,\u09b0\u09be\u09a4,\u0998\u09c1\u09ae
☀️ sun,morning,summer,\u09b8\u0995\u09be\u09b2
🌧️ rain,\u09ac\u09c3\u09b7\u09cd\u099f\u09bf
📚 book,books,study,read,school,\u09ac\u0987,\u09aa\u09a1\u09bc\u09be,\u09b8\u09cd\u0995\u09c1\u09b2
✍️ write,script,\u09b2\u09c7\u0996\u09be
🧠 brain,smart,mind,mindset,\u09ae\u09b8\u09cd\u09a4\u09bf\u09b7\u09cd\u0995
👀 look,watch,see,\u09a6\u09c7\u0996\u09c1\u09a8,\u09a6\u09c7\u0996\u09cb
👇 below,comment,link,\u09a8\u09bf\u099a\u09c7,\u0995\u09ae\u09c7\u09a8\u09cd\u099f
👉 follow,subscribe,click,\u09ab\u09b2\u09cb,\u09b8\u09be\u09ac\u09b8\u09cd\u0995\u09cd\u09b0\u09be\u0987\u09ac
🎁 free,gift,bonus,\u09ab\u09cd\u09b0\u09bf,\u0989\u09aa\u09b9\u09be\u09b0
🛒 buy,shop,shopping,order,\u0995\u09bf\u09a8\u09c1\u09a8,\u0985\u09b0\u09cd\u09a1\u09be\u09b0
👨‍👩‍👧 family,\u09aa\u09b0\u09bf\u09ac\u09be\u09b0
👶 baby,kid,kids,child,children,\u09b6\u09bf\u09b6\u09c1,\u09ac\u09be\u099a\u09cd\u099a\u09be
🐶 dog,\u0995\u09c1\u0995\u09c1\u09b0
🐱 cat,\u09ac\u09bf\u09a1\u09bc\u09be\u09b2
⚽ football,soccer,\u09ab\u09c1\u099f\u09ac\u09b2
🏏 cricket,\u0995\u09cd\u09b0\u09bf\u0995\u09c7\u099f
🤝 deal,together,partner,friends,friend,\u09ac\u09a8\u09cd\u09a7\u09c1,\u098f\u0995\u09b8\u09be\u09a5\u09c7
😢 sad,cry,\u0995\u09b7\u09cd\u099f,\u0995\u09be\u09a8\u09cd\u09a8\u09be
😡 angry,hate,\u09b0\u09be\u0997
🙏 thanks,thank,please,pray,\u09a7\u09a8\u09cd\u09af\u09ac\u09be\u09a6
💯 hundred,perfect,percent,\u09e7\u09e6\u09e6,\u09a8\u09bf\u0996\u09c1\u0981\u09a4
🔒 security,safe,password,lock,private,\u09a8\u09bf\u09b0\u09be\u09aa\u09a6,\u09aa\u09be\u09b8\u0993\u09af\u09bc\u09be\u09b0\u09cd\u09a1
🤖 ai,robot,\u09b0\u09cb\u09ac\u099f
`))
export const HOOKS = new Set('why how what secret secrets never always mistake mistakes nobody everyone truth stop imagine surprising actually crazy worst best biggest first free money story changed change learned proven simple warning hack trick finally believe wrong \u0995\u09c7\u09a8 \u0995\u09bf\u09ad\u09be\u09ac\u09c7 \u0995\u09c0\u09ad\u09be\u09ac\u09c7 \u09b0\u09b9\u09b8\u09cd\u09af \u0995\u0996\u09a8\u09cb \u09ad\u09c1\u09b2 \u09b8\u09c7\u09b0\u09be \u09b8\u09ac\u099a\u09c7\u09af\u09bc\u09c7 \u09b8\u09a4\u09cd\u09af\u09bf \u0985\u09ac\u09be\u0995 \u09aa\u09cd\u09b0\u09a5\u09ae \u099f\u09be\u0995\u09be \u0997\u09b2\u09cd\u09aa \u09b8\u09b9\u099c \u09b6\u09bf\u0996\u09c1\u09a8 \u099c\u09be\u09a8\u09c7\u09a8 क्यों कैसे राज गलती सबसे'.split(' '))
export const SMALL = new Set("the a an and or but if then so of to in on at by for with from as is are was were be been being am do does did have has had will would can could should may might must this that these those it its he she they we you i me my your our their his her them us not no yes very just really also there here when where who which what why how all any some more most much many than too up down out over about into going get got go gets like know think want say said one two let lets thing things because before after again now still even ever only own same other such way well okay ok right \u0986\u09ae\u09bf \u0986\u09ae\u09b0\u09be \u09a4\u09c1\u09ae\u09bf \u09a4\u09cb\u09ae\u09b0\u09be \u0986\u09aa\u09a8\u09bf \u0986\u09aa\u09a8\u09be\u09b0 \u0986\u09ae\u09be\u09b0 \u0986\u09ae\u09be\u09a6\u09c7\u09b0 \u09a4\u09be\u09b0 \u09a4\u09be\u09a6\u09c7\u09b0 \u098f\u0987 \u098f\u099f\u09be \u09b8\u09c7\u0987 \u0993 \u098f\u09ac\u0982 \u0995\u09bf\u09a8\u09cd\u09a4\u09c1 \u09af\u09c7 \u09af\u09a6\u09bf \u09a4\u09be\u09b9\u09b2\u09c7 \u09b9\u09af\u09bc \u09b9\u09ac\u09c7 \u09b9\u09af\u09bc\u09c7 \u09b9\u099a\u09cd\u099b\u09c7 \u099b\u09bf\u09b2 \u0986\u099b\u09c7 \u09a8\u09c7\u0987 \u09a8\u09be \u0995\u09b0\u09c7 \u0995\u09b0\u09be \u0995\u09b0\u09a4\u09c7 \u0995\u09b0\u099b\u09bf \u09a5\u09c7\u0995\u09c7 \u099c\u09a8\u09cd\u09af \u09b8\u09be\u09a5\u09c7 \u09ae\u09a7\u09cd\u09af\u09c7 \u098f\u0995\u099f\u09be \u098f\u0995\u099f\u09bf \u0995\u09bf \u0995\u09c0 \u0995\u09c7\u09a8 \u09a4\u09cb \u0986\u09b0 \u0996\u09c1\u09ac \u0985\u09a8\u09c7\u0995 \u09b8\u09ac".split(' '))
/** Words that are bleeped when the user has not made a list. It is only shown with its middle letters covered. */
export const RUDE = 'fuck, fucking, fucked, fucker, motherfucker, shit, shitty, bullshit, bitch, bitches, asshole, bastard, dick, pussy, cunt, slut, whore, damn'
export const veil = (s: string) => (s.length < 3 ? s : s[0] + '*'.repeat(Math.max(1, s.length - 2)) + s[s.length - 1])
export const split = (s: string) => s.split(/[,\n;]+/).map((x) => x.trim().toLowerCase().normalize('NFC')).filter(Boolean)
