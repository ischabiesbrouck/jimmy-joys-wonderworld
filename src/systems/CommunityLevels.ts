/**
 * How the neighbourhood is doing right now (0..1), shared with the systems
 * that react to it: more incidents when the community is weak, more
 * greetings when it's strong. Written by the Community system.
 */
export const communityLevels = {
  /** The neighbourhood: trust and safety together. */
  society: 0.5,
  /** How good your own explorer feels. */
  mood: 0.6,
};
