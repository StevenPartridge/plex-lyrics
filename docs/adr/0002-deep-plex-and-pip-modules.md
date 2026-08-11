# Deepen the Plex Adapter, PiP View, and lifecycle Modules

The runtime concentrates Plex selectors and synthetic interactions in one concrete Plex page Adapter, PiP document behavior in one View Module, and timers/preferences/PiP lifecycle in one controller Module. We rejected one file per control, generic DOM wrappers, a universal provider Interface, and an event bus because they fail the deletion test or create hypothetical seams; deterministic fake host and view Adapters provide the real test seams.
