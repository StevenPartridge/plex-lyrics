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

  const api = Object.freeze({ entries, timeEndings, createDeck, preloadTexts, timeCheck, TIME_WINDOW_MS });
  root.PlexLyricsPipDjContent = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
