// Is this a self-paced student's own copy? `stage init tier1` writes .cydeo/stage.json; the live-class repo has none.
// Scripts use it to choose words only: the live class has sessions and lab sheets (L00..L10), the self-paced course has lessons.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const SELF_PACED = existsSync(join('.cydeo', 'stage.json'));
