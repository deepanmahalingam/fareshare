import { createHandler } from '../_shared/http.ts';
import { createDeps } from '../_shared/deps.ts';
import { joinTrip } from './action.ts';

Deno.serve(createHandler(createDeps(), joinTrip));
