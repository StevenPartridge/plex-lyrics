((root) => {
  const entries = [
    { id: 'incoming-01', category: 'incoming', text: 'Coming up: {title}, by {artist}.' },
    { id: 'incoming-02', category: 'incoming', text: 'Next up, {artist}. This is {title}.' },
    { id: 'incoming-03', category: 'incoming', text: "Here's {title}, from {artist}. Stay a while." },
    { id: 'incoming-04', category: 'incoming', text: 'Back to the music. {artist}, with {title}.' },
    { id: 'incoming-05', category: 'incoming', text: "A little room for {artist}. Here's {title}." },
    { id: 'incoming-06', category: 'incoming', text: "Let's give this one some room. {title}, by {artist}." },
    { id: 'incoming-07', category: 'incoming', text: "Keep it here. This is {title}, from {artist}." },
    { id: 'incoming-08', category: 'incoming', text: "Good company for whatever you're doing. {title}, by {artist}." },
    { id: 'incoming-09', category: 'incoming', text: 'Stay with me. {artist}, and {title}.' },
    { id: 'incoming-10', category: 'incoming', text: 'Ready for another? {artist}, with {title}.' },
    { id: 'incoming-11', category: 'incoming', text: 'Coming your way: {title}, from {artist}.' },
    { id: 'incoming-12', category: 'incoming', text: "Let's keep the music moving. Here's {title}, by {artist}." },
    { id: 'back-01', category: 'back', text: 'That was {previousTitle}, by {previousArtist}. Stay with me.' },
    { id: 'back-02', category: 'back', text: "You've just heard {previousArtist}, with {previousTitle}. More music on the way." },
    { id: 'back-03', category: 'back', text: 'That was {previousArtist}. The track was {previousTitle}.' },
    { id: 'back-04', category: 'back', text: "{previousTitle}, from {previousArtist}. Let's keep this going." },
    { id: 'back-05', category: 'back', text: 'A little space after that one. {previousTitle}, by {previousArtist}.' },
    { id: 'back-06', category: 'back', text: 'Just heard: {previousTitle}, from {previousArtist}. Back to the music.' },
    { id: 'back-07', category: 'back', text: 'The last word there went to {previousArtist}. That was {previousTitle}.' },
    { id: 'back-08', category: 'back', text: "We've just had {previousTitle}, by {previousArtist}. Plenty more to play." },
    { id: 'back-09', category: 'back', text: 'One to leave ringing for a moment. {previousTitle}, from {previousArtist}.' },
    { id: 'back-10', category: 'back', text: 'That was {previousTitle}. {previousArtist}, keeping us company.' },
    { id: 'back-11', category: 'back', text: 'Looking back a moment: {previousArtist}, with {previousTitle}.' },
    { id: 'back-12', category: 'back', text: "That last one was {previousTitle}, by {previousArtist}. Glad you're here." },
    { id: 'link-01', category: 'link', text: 'That was {previousTitle}, by {previousArtist}. Next, {title}, from {artist}.', sameArtistText: 'That was {previousTitle}. Staying with {artist} for {title}.' },
    { id: 'link-02', category: 'link', text: 'From {previousArtist} to {artist}. {previousTitle} behind us; {title} coming up.', sameArtistText: 'More from {artist}, taking us from {previousTitle} to {title}.' },
    { id: 'link-03', category: 'link', text: '{previousTitle}, from {previousArtist}. Stay with me for {artist}, and {title}.', sameArtistText: "{previousTitle} behind us. Here's another from {artist}: {title}." },
    { id: 'link-04', category: 'link', text: "We've just had {previousArtist} with {previousTitle}. Here's {title}, by {artist}.", sameArtistText: "We've just had {previousTitle}, by {artist}. Next up, {title}." },
    { id: 'link-05', category: 'link', text: "Leaving {previousTitle}, by {previousArtist}. Let's get into {title}, from {artist}.", sameArtistText: "Leaving {previousTitle}. Let's stay with {artist} for {title}." },
    { id: 'link-06', category: 'link', text: 'A little {previousArtist}, now a little {artist}. {previousTitle} into {title}.', sameArtistText: 'A little more {artist}. {previousTitle} into {title}.' },
    { id: 'link-07', category: 'link', text: '{previousTitle} was the last one, from {previousArtist}. {artist} takes over with {title}.', sameArtistText: '{previousTitle} was the last one. {artist} returns with {title}.' },
    { id: 'link-08', category: 'link', text: 'Thanks to {previousArtist} for {previousTitle}. Coming your way, {artist} with {title}.', sameArtistText: "Thanks to {artist} for {previousTitle}. Here's {title}." },
    { id: 'link-09', category: 'link', text: "Keep that last one in mind: {previousTitle}, by {previousArtist}. Here's {artist}, with {title}.", sameArtistText: 'Keep {previousTitle} in mind. More from {artist}, with {title}.' },
    { id: 'link-10', category: 'link', text: "The handover: {previousArtist}'s {previousTitle}, to {title}, by {artist}.", sameArtistText: 'The handover: {previousTitle} to {title}, both from {artist}.' },
    { id: 'link-11', category: 'link', text: 'That was {previousArtist}, with {previousTitle}. Ready for {artist}? This is {title}.', sameArtistText: 'That was {previousTitle}. Ready for more {artist}? This is {title}.' },
    { id: 'link-12', category: 'link', text: '{previousTitle}, by {previousArtist}, setting us up for {title}, from {artist}.', sameArtistText: "{previousTitle}, setting us up for more {artist}. Here's {title}." },
    { id: 'continuity-01', category: 'continuity', text: "I'll keep the music coming. You make yourself at home." },
    { id: 'continuity-02', category: 'continuity', text: "Wherever you're listening, glad you've got this on." },
    { id: 'continuity-03', category: 'continuity', text: "A little company, a little music. Let's keep going." },
    { id: 'continuity-04', category: 'continuity', text: "Stay a while. I've got more music for you." },
    { id: 'continuity-05', category: 'continuity', text: "Make yourself comfortable. We'll let the music do the talking." },
    { id: 'continuity-06', category: 'continuity', text: "For the long way home, or nowhere in particular. Here's a little more music." },
  ].map(Object.freeze);
  Object.freeze(entries);
  const normalize = (value) => String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  const valid = (song) => Boolean(song?.title && song?.artist);

  function createDeck(random, catalogue = entries) {
    const used = new Set();
    let previous = '';
    return Object.freeze({
      next(context = {}, accept = () => true) {
        const current = valid(context.current);
        const prior = valid(context.previous);
        const values = { title: context.current?.title, artist: context.current?.artist,
          previousTitle: context.previous?.title, previousArtist: context.previous?.artist };
        const sameArtist = current && prior && normalize(context.current.artist) === normalize(context.previous.artist);
        const eligible = catalogue.filter((entry) => entry.category === 'continuity'
          || (entry.category === 'incoming' && current) || (entry.category === 'back' && prior)
          || (entry.category === 'link' && current && prior)).map((entry) => {
          const text = sameArtist && entry.sameArtistText ? entry.sameArtistText : entry.text;
          return { ...entry, text: text.replace(/\{(title|artist|previousTitle|previousArtist)\}/g, (_, field) => values[field]) };
        }).filter((entry) => accept(entry.text));
        if (!eligible.length) return null;
        let remaining = eligible.filter((entry) => !used.has(entry.id));
        if (!remaining.length) { used.clear(); remaining = eligible; }
        const different = remaining.filter((entry) => entry.id !== previous);
        const choices = different.length ? different : remaining;
        const entry = choices[Math.floor(random() * choices.length)];
        used.add(entry.id);
        previous = entry.id;
        return entry;
      },
    });
  }

  // Researched scripts and evidence: docs/dj-catalogues/pusa-1995.md.
  const songCatalogues = [{
    id: 'pusa-1995',
    artists: ['The Presidents of the United States of America',
      'Presidents of the United States of America', 'The Presidents of the USA', 'The Presidents of the U.S.A.'],
    songs: [
      { title: "Kitty", aliases: [], texts: [
        "The first PopLlama edition bleeped Kitty. Apparently, even a song about petting a cat can require an editorial department. The Presidents started this album with a very small controversy.",
        "Kitty, by the Presidents, captures that special relationship where you provide food, shelter, and affection, and your roommate occasionally attacks your trousers. Cat people will recognize the arrangement.",
        "Some bands open an album by announcing their artistic mission. The Presidents open with Kitty. Same confidence, considerably more risk of somebody knocking a glass off the table.",
      ] },
      { title: "Feather Pluckn", aliases: ["Feather Pluckin", "Feather Pluck'n"], texts: [
        "Feather Pluckn began as an excuse to play with a phase shifter, according to Chris Ballew. Sometimes a new pedal is all the creative direction a band needs.",
        "The first version of Feather Pluckn had a more obvious Beatles detour. The Presidents cut that section for Columbia, leaving record collectors with one more reason to compare copies.",
        "Feather Pluckn is a lovely title to hand a radio presenter. A little confidence, careful diction, and suddenly keeping your job becomes part of the performance.",
      ] },
      { title: "Lump", aliases: [], texts: [
        "Chris Ballew described Lump as his attempt to write a Buzzcocks song. That's a fine recipe: sharp pop instincts, plenty of momentum, and absolutely no room to get comfortable.",
        "When Weird Al turned Lump into Gump, Chris Ballew called it a bigger honor than a Grammy nomination. Some career milestones come with a very unusual measuring stick.",
        "Lump takes just over two minutes to become permanently familiar. The Presidents understood that an earworm doesn't need a long visit. It only needs to find the spare key.",
      ] },
      { title: "Stranger", aliases: [], texts: [
        "Stranger draws on personal ads from Seattle's weekly paper of the same name. Before dating apps, the Presidents found a whole song's worth of romantic chaos in print.",
        "Stranger, by the Presidents, feels like a missed connection that accidentally became a singalong. You can lose somebody in a crowd and still give the rest of us a chorus.",
        "The awkwardness in Stranger is wonderfully familiar: noticing everything about someone, then forgetting how sentences work. A strong argument for letting the band handle the introduction.",
      ] },
      { title: "Boll Weevil", aliases: [], texts: [
        "Chris Ballew recalled writing Boll Weevil on a four-track in his mother's office. That is quite a place to launch a rock career devoted to making small creatures sound enormous.",
        "Boll Weevil gives a couch-bound bug a starring role. Finally, a rock character for anyone who's ever canceled plans because they were already sitting down.",
        "Boll Weevil is what happens when a nature documentary lets the rhythm section write the script. The wildlife gets stranger, and nobody is whispering respectfully in the undergrowth.",
      ] },
      { title: "Peaches", aliases: [], texts: [
        "Peaches grew out of Chris Ballew waiting beneath a peach tree for someone he had a crush on. She wasn't home. The song, fortunately, had somewhere to go.",
        "Peaches makes a simple daydream sound like a complete life plan. Leave town, simplify things, pick a snack, and worry about the paperwork after the record finishes.",
        "Buying fruit after hearing Peaches is a small test of self-control. You only needed bread. Now you're standing in produce, mentally booking a festival for one.",
      ] },
      { title: "Dune Buggy", aliases: [], texts: [
        "Dune Buggy puts a spider behind the wheel. If you've ever seen one sprint across a bathroom, you'll understand why the Presidents thought it deserved a vehicle.",
        "The tiny adventure in Dune Buggy gets the full rock treatment. It's a useful reminder that a song doesn't need a grand subject to make the room feel bigger.",
        "Chris Ballew traced Dune Buggy to wanting music to lighten up after the nineteen ninety-three MTV awards. His answer had more wheels than solemn speeches.",
      ] },
      { title: "We Are Not Going to Make It", aliases: ["We Are Not Gonna Make It", "We're Not Gonna Make It"], texts: [
        "We Are Not Going to Make It was written by Ben Reiser. The Presidents borrowed a song about failure and put it on their breakthrough album. Timing is everything.",
        "We Are Not Going to Make It is a pep talk for people suspicious of pep talks. Sometimes lowering expectations is the quickest way to get everyone singing together.",
        "The Presidents spend less than two minutes predicting disaster on We Are Not Going to Make It. Very efficient. Most bands need an entire documentary to reach that conclusion.",
      ] },
      { title: "Kick Out the Jams", aliases: [], texts: [
        "Kick Out the Jams comes from MC5, with the Presidents taking a very free hand with the words. Think of it as a borrowed engine in a thoroughly homemade rocket.",
        "The Presidents' Kick Out the Jams is around eighty-five seconds long. Get comfortable quickly. This particular rock and roll party has apparently booked the room by the minute.",
        "Kick Out the Jams is the point where the Presidents briefly sound like they're campaigning for a louder living room. A platform with unusually clear objectives and very enthusiastic drumming.",
      ] },
      { title: "Body", aliases: [], texts: [
        "Chris Ballew said Body joined ideas from two different periods of his life. The band did the arranging together. A reminder that a good song can arrive in installments.",
        "Body sounds like a love-song title until you meet the animals in it. The Presidents have a remarkable gift for making the garden feel slightly more unsettling.",
        "At over four minutes, Body is the longest track on the original album. For this band, that's practically room service, a late checkout, and a second cup of coffee.",
      ] },
      { title: "Back Porch", aliases: [], texts: [
        "That country guitar moment in Back Porch is Dave Dederer on a borrowed Supro. He said it was his brief chance to sound like he came from Nashville.",
        "Back Porch is a retirement plan with unusually good amplification. Pull up a chair, let the afternoon stretch out, and allow the Presidents to handle the neighborhood complaints.",
        "Back Porch brings the album's cats and peaches back into view. Even the Presidents' most relaxed hangout seems to require a surprisingly crowded guest list.",
      ] },
      { title: "Candy", aliases: [], texts: [
        "Candy predates the Presidents: Chris Ballew played it with his earlier band, Egg. Apparently, this particular sweet had a longer shelf life than anyone could reasonably expect.",
        "Candy, by the Presidents, has the sort of romance that makes moderation sound sensible and completely impossible. A little sweetness, a little trouble, and no useful portion guidance.",
        "The original album puts Candy just before Naked and Famous. That's a very particular evening out. I would bring a jacket and avoid making any firm promises.",
      ] },
      { title: "Naked and Famous", aliases: ["Naked & Famous"], texts: [
        "Soundgarden's Kim Thayil guests on Naked and Famous. The album credits call his contribution guitar noodles, which is a wonderfully casual label for that much Seattle guitar firepower.",
        "Under the grin, Naked and Famous has a sharp eye for Los Angeles and the business of being noticed. The joke works because the ambition is just a little too recognizable.",
        "Naked and Famous closes the Presidents' debut with a career goal that sounds exhausting in winter. Fame has its complications. A decent coat solves at least one of them.",
      ] },
    ],
  }].map((catalogue) => Object.freeze({ ...catalogue,
    artists: Object.freeze(catalogue.artists),
    songs: Object.freeze(catalogue.songs.map((song) => Object.freeze({ ...song,
      aliases: Object.freeze(song.aliases), texts: Object.freeze(song.texts) }))),
  }));
  Object.freeze(songCatalogues);

  const catalogueKey = (song) => JSON.stringify([normalize(song?.artist), normalize(song?.title).replace(/['’]/g, '')]);
  const songIndex = new Map();
  for (const catalogue of songCatalogues) {
    catalogue.songs.forEach((song, index) => {
      const match = { catalogue, index, key: `${catalogue.id}-${index}` };
      for (const artist of catalogue.artists) {
        for (const title of [song.title, ...song.aliases]) songIndex.set(catalogueKey({ title, artist }), match);
      }
    });
  }

  function createSongDeck(random) {
    const states = new Map();
    function get(song, accept = () => true) {
      const match = songIndex.get(catalogueKey(song));
      if (!match) return null;
      if (!states.has(match.key)) states.set(match.key, { used: new Set(), previous: -1, pending: null });
      const state = states.get(match.key);
      if (state.pending && accept(state.pending.text)) return state.pending;
      const texts = match.catalogue.songs[match.index].texts;
      const refill = state.used.size === texts.length;
      const remaining = texts.map((text, index) => ({ text, index }))
        .filter((entry) => (refill || !state.used.has(entry.index)) && accept(entry.text));
      const different = remaining.filter((entry) => entry.index !== state.previous);
      const choices = texts.length > 1 ? different : remaining;
      if (!choices.length) return null;
      if (refill) state.used.clear();
      const entry = choices[Math.floor(random() * choices.length)];
      const plan = Object.freeze({ text: entry.text, commit() {
        // Warming, canceled previews and skipped transitions do not advance the rotation.
        if (state.pending !== plan) return;
        state.used.add(entry.index);
        state.previous = entry.index;
        state.pending = null;
      } });
      state.pending = plan;
      return plan;
    }
    return Object.freeze({ get, has: (song) => songIndex.has(catalogueKey(song)), preloadTexts(song) {
      const match = songIndex.get(catalogueKey(song));
      if (!match) return [];
      // A bounded prediction from our authored sequence, never Plex's queue or Up Next.
      // Two successors let a long track prepare the song after a short interlude.
      const upcoming = [1, 2].map((offset) => {
        const next = match.catalogue.songs[(match.index + offset) % match.catalogue.songs.length];
        return get({ title: next.title, artist: match.catalogue.artists[0] }).text;
      });
      return [...new Set([...upcoming, get(song).text])];
    } });
  }

  const TIME_WINDOW_MS = 3 * 60 * 1000;
  const HOURS = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
  const timeEndings = Object.freeze({
    morning: Object.freeze(['Coffee on, music on.', 'A little music for your morning.', "Let's get the day moving."]),
    afternoon: Object.freeze(['Make a little room for the music.', "Whatever you're up to, glad you're here.", "Let's keep the afternoon moving."]),
    evening: Object.freeze(['Get your beers out and your bottle openers ready.', 'Settle in. The music is staying on.', 'Good company for the evening.']),
    night: Object.freeze(['Still here, still playing.', 'A little company after hours.', 'Settle in. We have more music.']),
  });

  function timeCheck(date) {
    if (!Number.isFinite(date.getTime())) return null;
    const elapsed = (date.getMinutes() % 30) * 60000 + date.getSeconds() * 1000 + date.getMilliseconds();
    const offset = elapsed <= 15 * 60000 ? elapsed : elapsed - 30 * 60000;
    if (Math.abs(offset) > TIME_WINDOW_MS) return null;
    const boundary = date.getTime() - offset;
    const local = new Date(boundary);
    const hour = local.getHours();
    const time = local.getMinutes() === 30 ? `half past ${HOURS[hour % 12]}` : `${HOURS[hour % 12]} o'clock`;
    const prefix = Math.abs(offset) <= 30000 ? `It's ${time}.`
      : offset < 0 ? `We're coming up to ${time}.` : `Just after ${time}.`;
    const endings = hour >= 5 && hour < 12 ? timeEndings.morning
      : hour >= 16 && hour < 22 ? timeEndings.evening
        : hour >= 22 || hour < 5 ? timeEndings.night : timeEndings.afternoon;
    return { boundary, lines: endings.map((ending) => `${prefix} ${ending}`) };
  }

  // Future back-announcements need only the track already playing, never a queue lookup.
  function preloadTexts(song) {
    if (!valid(song)) return entries.filter((entry) => entry.category === 'continuity').map((entry) => entry.text);
    return [...entries.filter((entry) => entry.category === 'continuity'),
      ...entries.filter((entry) => entry.category === 'back')].map((entry) => entry.text
      .replace(/\{(previousTitle|previousArtist)\}/g, (_, field) => field === 'previousTitle' ? song.title : song.artist));
  }

  const api = Object.freeze({ entries, songCatalogues, timeEndings, createDeck, createSongDeck, preloadTexts, timeCheck, TIME_WINDOW_MS });
  root.PlexLyricsPipDjContent = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
