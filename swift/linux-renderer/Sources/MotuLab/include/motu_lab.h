// The lab's determinism (lab_random.c).
#ifndef MOTU_LAB_H
#define MOTU_LAB_H

/// Restarts the lab's random stream from its seed: the renderer calls it before it builds an island,
/// so a state draws the same numbers whichever states came before it.
void motu_lab_random_reset(void);

#endif
