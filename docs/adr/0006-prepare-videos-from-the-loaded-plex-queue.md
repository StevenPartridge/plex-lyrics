# Prepare music video alternatives from the loaded shuffle order

This decision amends ADR 0004 and replaces the sample in ADR 0005. Up next reads the local queue while PiP is open. Only the video opt-in enables external matching, player preparation and local match history. Skipping requires a second opt-in.

The listener wants a matched video to play in place of its queued song, starting at that song’s turn. Read the current occurrence and up to three contiguous successors already loaded by Plex, using the playback controls’ React ancestors and Plex’s local queue and metadata entities. Check the prediction against Plex’s actual selection on-device before starting playback.

A missing or stale prediction, an unresolved match, or an unsupported playback boundary leaves Plex in charge. An artist- or label-published lyric video is an acceptable alternative. A live performance is ineligible for a studio recording. Plex retains its own shuffle order and selects successors.

Enabling queued music videos permits sending the current or immediately upcoming artist and title to TheAudioDB’s public track search. The session uses the returned music video link after checking the artist, song title, and YouTube ID. The PiP menu names the provider at the point of opt-in. Firefox declares website content transmission at installation.

The separate **Skip songs without videos** opt-in extends the lookup window to three already-loaded successors so a run of misses can be resolved during the current video. Check each artist and title in order until the first match or unresolved request. Let Plex select each successor through Next, advancing past confirmed misses and explicit YouTube removal or embedding restrictions only.

The listener approved Wikidata as a fallback after a completed TheAudioDB search yields no usable link. The existing opt-in names both catalogs and YouTube. TheAudioDB may resolve the artist alone for a missing track. Only a public MusicBrainz artist ID goes into the Wikidata query. The title comparison stays local, and YouTube oEmbed receives the candidate video URL to check the title and uploader. This shares the original search deadline, cancellation and history entry. A service failure leaves playback with Plex.
