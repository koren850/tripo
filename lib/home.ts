// The words that present the product on the page at "/", for someone who is in no trip there. They stand here once and are
// used twice: the app shows them in the reader's language (web/src/ui/home/Intro.tsx), and the Worker writes them into the
// page in English for search engines and assistants, which often don't run the app (worker/home-page.ts).
// Say only what the app does today.

/** Marks a text for translation, like tk() in web/src/i18n (scripts/build/i18n-keys.ts finds it by this name). */
const tk = (text: string) => text;

/** {app} is the product's name. */
export const HOME: {
  title: string;
  lead: string;
  shots: [string, string][];
  featuresTitle: string;
  features: [string, string][];
  questionsTitle: string;
  questions: [string, string][];
} = {
  title: tk("One shared map for your whole trip"),
  lead: tk(
    "{app} is a trip map for groups. Everyone adds places, sees changes at once, and has it all on their phone, also without a connection.",
  ),
  /** Pictures of the app, static/shot-<name>.webp (480 by 1039, from docs/shots): [name, what it shows]. */
  shots: [
    ["map", tk("The map of a trip on a phone, with the nearest places below it")],
    ["list", tk("The list of places, with pictures and how far each one is")],
    ["place", tk("One place, with its picture, opening hours and who wants to go")],
  ],
  featuresTitle: tk("What it does"),
  /** One line each: [what, how]. */
  features: [
    [
      tk("Plan together"),
      tk(
        "Places to see, eat and stay, with photos, opening hours and notes. What one person adds, the others see at once.",
      ),
    ],
    [
      tk("Works offline"),
      tk(
        "The trip and its photos stay on your phone, and you can save the map too. Changes are sent when you are back online.",
      ),
    ],
    [
      tk("Private"),
      tk(
        "Only people who were invited, and whoever runs this site, can open a trip. There are no ads and no tracking.",
      ),
    ],
    [
      tk("Fits the trip"),
      tk("Start from a template for a city, hiking, a road trip, the beach or skiing, and change it as you like."),
    ],
    [
      tk("Nothing gets lost"),
      tk("Every change is in the history, with who made it. Any earlier version can be brought back."),
    ],
    [
      tk("An assistant can help"),
      tk("Connect Claude or another AI assistant to a trip, and it looks up places and puts them on the map."),
    ],
  ],
  questionsTitle: tk("Questions"),
  /** [question, answer] */
  questions: [
    [
      tk("How do I join a trip?"),
      tk(
        "Open the invitation you got from someone on the trip, and press “Join the trip”. You need no account and no password.",
      ),
    ],
    [
      tk("How do I start a trip?"),
      tk(
        "Whoever runs this site makes new trips: ask them for one, and you become its owner. Or run a copy of your own, which is free.",
      ),
    ],
    [
      tk("Do I have to install anything?"),
      tk(
        "No. It runs in the browser of your phone or computer. You can add it to the home screen, so that it opens like an app.",
      ),
    ],
    [tk("Who can see our trip?"), tk("The people on it, and whoever runs this site. Search engines can’t find it.")],
    [
      tk("What does it cost?"),
      tk("Nothing. It is free and open source, and anyone can run their own copy on Cloudflare’s free plan."),
    ],
    [
      tk("Which languages are there?"),
      tk(
        "The app comes in 15 languages, among them English, Spanish, Chinese, Hindi and Arabic. A trip can add others, and each person chooses their own.",
      ),
    ],
  ],
};
