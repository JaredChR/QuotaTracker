# Spikes (DISPOSABLE - not production code)

Isolated experiments that check provider mechanisms before design. Nothing here may be
imported by the application. Every script has a hard timeout, kills only the process tree it
started, and prints redacted output: field names, types, percentages and reset times only.

Runtime data (isolated CLI homes) lives in `.local/`, which is git-ignored.
