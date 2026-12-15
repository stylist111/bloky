/*
 * This file is part of eyeo's Web Extension Ad Blocking Toolkit (EWE),
 * Copyright (C) 2006-present eyeo GmbH
 *
 * EWE is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * EWE is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with EWE.  If not, see <http://www.gnu.org/licenses/>.
 */

export let filterEngine = {
  filterStorage: {
    subscriptions() {
      // eslint-disable-next-line no-undef
      return global.filterStorageSubscriptions;
    },
    get firstRun() {
      // eslint-disable-next-line no-undef
      return global.filterStorageFirstRun === true;
    },
    hasSubscription(subscription) {
      // eslint-disable-next-line no-undef
      return global.filterStorageSubscriptions.includes(subscription);
    },
    addSubscription(subscription) {
      // eslint-disable-next-line no-undef
      global.filterStorageSubscriptions.push(subscription);
    },
    removeSubscription(subscription) {
      // eslint-disable-next-line no-undef
      global.filterStorageSubscriptions =
        // eslint-disable-next-line no-undef
        global.filterStorageSubscriptions.filter(it => it !== subscription);
    },
    updateSubscriptionFilters(subscription, filterText) {
      subscription.filterCount = filterText.length;
    },
    synchronizer: {
      isExecuting() {
        return false;
      },
      execute() {}
    }
  },
  defaultMatcher: {
    match() {
      return null;
    }
  }
};
export function convertFilter() {}
// eslint-disable-next-line no-undef
export let addonBundledSubscriptions = global.addonBundledSubscriptions;
export let addonBundledSubscriptionsPath;
export default {
  start() {}
};
export function readFileContent() {
  return globalThis.fileContent;
}
export class EventDispatcher {}

export function getFilterTextByRuleId(id) {
  // eslint-disable-next-line no-undef
  return global.getFilterTextByRuleId(id);
}

export let IO = {};

/**
 * Records the subscription in `global.dynamicRulesDisabledFor`, if a test has
 * set it to an array.
 * @param {string} subscriptionId The ID of the subscription.
 */
export function disableDynamicRules(subscriptionId) {
  // eslint-disable-next-line no-undef
  if (global.dynamicRulesDisabledFor) {
    // eslint-disable-next-line no-undef
    global.dynamicRulesDisabledFor.push(subscriptionId);
  }
}
export function restoreDynamicRules() {}
export function isDnrSubscriptionUpdating(url) {}
export async function _awaitSavingComplete() {}
export function shouldNotifyActive(tabId, frames) {}
export async function patchSender() {}

export const ERROR_FILTER_NOT_FOUND = "filter_not_found";
export const ERROR_TOO_MANY_FILTERS = "too_many_filters";
export function onChangedFilter() {}
export function disableFilter() {}
export class FilterError extends Error {
  constructor(type) {
    super(type);
    this.type = type;
  }
}
