import { probePatternSearchEmptyReplacement } from './probe.mjs';
import { retireComposed } from '../brain-native/supersede.mjs';
export const patternSearchEmptySupersessions = {
  'ruflo-pattern-search-empty': {
    issue: 'https://github.com/ruvnet/ruflo/issues/3288',
    replacement: 'native healthy zero-hit pattern search without fallback; scoped degradation-classification regression',
    check: probePatternSearchEmptyReplacement,
    retire: context => retireComposed('ruflo-pattern-search-empty', context),
  },
};
