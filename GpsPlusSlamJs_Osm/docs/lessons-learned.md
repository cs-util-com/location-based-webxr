# Forest timing

Test first draws with a mix of drawable and pending tiles. A missing fetch
cell can leave a gap indefinitely, and the layer can reach `ready` even
when no tile was drawn. Use a clock that advances between draws to tell
the first tile apart from the last.
