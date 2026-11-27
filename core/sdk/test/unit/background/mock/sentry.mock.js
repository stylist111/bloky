export function getLastEvent() {}
export function getUserId() {}
export function setSampleRate() {}

export default {
  reportError(error) {
    // eslint-disable-next-line no-undef
    if (global.reportedErrors) {
      // eslint-disable-next-line no-undef
      global.reportedErrors.push(error);
    }
  },
  setFeatureFlags() {},
  start() {}
};
