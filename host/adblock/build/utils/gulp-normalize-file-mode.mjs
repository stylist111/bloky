/*
 * This file is part of Adblock Plus <https://adblockplus.org/>,
 * Copyright (C) 2006-present eyeo GmbH
 *
 * Adblock Plus is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * Adblock Plus is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with Adblock Plus.  If not, see <http://www.gnu.org/licenses/>.
 */

import { Transform } from "stream";

const FILE_MODE = 0o100644;

// Firefox Add-ons repackages extensions that contain executable files
// https://eyeo.atlassian.net/browse/OM-2133
function normalizeFileMode() {
  const transform = new Transform({ objectMode: true });

  transform._transform = (file, encoding, cb) => {
    if (file.stat && !file.isNull()) {
      file.stat.mode = FILE_MODE;
    }

    cb(null, file);
  };

  return transform;
}

export default normalizeFileMode;
