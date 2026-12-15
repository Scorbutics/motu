// Lagoon EVIDENCE for add-person: the name being typed is the field's own, so its one seeded state is
// the empty field beside the sample group.
import type { Scenario } from '@motujs/runtime/mock';
import { members } from '../shared/sample';

export const scenarios: Scenario[] = [{ name: 'empty field', seed: { members } }];
