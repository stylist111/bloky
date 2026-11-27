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

const listeners = new Map();

export const filterNotifier = {
  on(name, listener) {
    listeners.set(name, [...(listeners.get(name) || []), listener]);
  },
  off(name, listener) {
    listeners.set(
      name, (listeners.get(name) || []).filter(each => each !== listener));
  },
  emit(name, ...args) {
    for (const listener of listeners.get(name) || []) {
      listener(...args);
    }
  }
};

// Exposed so that tests can emit the notifications that the module under
// test listens to.
// eslint-disable-next-line no-undef
global.filterNotifier = filterNotifier;
