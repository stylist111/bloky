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

import expect from "expect";
import { validateRemoteConfig } from "../src/validator.js";

const SCHEMA_ID = "1";

const complexExperiment = [
  {
    experimentId: "experiment-1",
    name: "An experiment",
    enabled: false,
    variants: [
      {
        variantId: "exp1-small",
        flags: { exp1_flag: "small" },
        mods: [0, 200],
      },
      {
        variantId: "exp1-medium",
        flags: { exp1_flag: "medium" },
        mods: [200, 600],
      },
      {
        variantId: "exp1-large",
        flags: { exp1_flag: "large" },
        mods: [600, 1000],
      },
    ],
  },
  {
    experimentId: "experiment-2",
    variants: [
      {
        variantId: "exp2-control",
        name: "The single variant",
        flags: { exp2_flag: "control" },
        mods: [0, 100],
      },
    ],
  },
];

const complexCohorts = [
  {
    name: "MAU Top 20 countries, free users, with install date older than 9 days and not an admin install type",
    conditions: {
      all: [
        {
          fact: "countryCode",
          operator: "in",
          value: ["US", "DE", "RO"],
        },
        {
          fact: "installDate",
          operator: "olderThan",
          value: 777600000,
        },
        {
          fact: "hasPremium",
          operator: "equal",
          value: false,
        },
        {
          not: {
            fact: "installType",
            operator: "equal",
            value: "admin",
          },
        },
      ],
    },
    event: {
      type: "top20_free_9d",
    },
  },
  {
    name: "Tier 1 country users",
    conditions: {
      all: [
        {
          fact: "countryCode",
          operator: "in",
          value: ["US", "FR", "DE", "CA", "IE", "NO"],
        },
      ],
    },
    event: {
      type: "tier1",
    },
  },
  {
    // This example demonstates nested boolean logic
    // define a rule for detecting if the user has
    // high block count since last seeing a OPD.
    // (has a block count of 100 AND has seen an OPD in 5 days)
    // OR
    // (has a block count of 200 AND has seen an OPD in 6 days)
    name: "overlay complex cohort for validation purposes",
    conditions: {
      any: [
        {
          all: [
            {
              fact: "lastSawOPDCampaign",
              operator: "greaterThan",
              value: 432000000, // 5 days in milliseconds
            },
            {
              fact: "totalBlockCount",
              operator: "greaterThanInclusive",
              value: 100,
            },
          ],
        },
        {
          all: [
            {
              fact: "lastSawOPDCampaign",
              operator: "greaterThan",
              value: 518400000, // 6 days in milliseconds
            },
            {
              not: {
                fact: "totalBlockCount",
                operator: "greaterThanInclusive",
                value: 200,
              },
            },
          ],
        },
      ],
    },
    event: {
      type: "highBlockCountAndHasnotSeenOPD",
    },
  },
];

const complexExperimentData = {
  schemaId: SCHEMA_ID,
  experiments: complexExperiment,
};

const complexExperimentAndCohortData = {
  schemaId: SCHEMA_ID,
  experiments: complexExperiment,
  cohorts: complexCohorts,
};

describe("Cohort Data Validation", function () {
  async function expectErrors(data, expectedErrors) {
    expect(validateRemoteConfig(data).errors).toEqual(expectedErrors);
  }

  it("marks a more complex config as valid", async function () {
    expect(validateRemoteConfig(complexExperimentData)).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it("marks a simple config with cohorts as valid", async function () {
    const data = {
      schemaId: SCHEMA_ID,
      experiments: [],
      cohorts: [],
    };
    expect(validateRemoteConfig(data)).toEqual({ errors: [], warnings: [] });
  });

  it("marks a more complex config with cohorts as valid", async function () {
    expect(validateRemoteConfig(complexExperimentAndCohortData)).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it("reports missing cohorts array", async function () {
    await expectErrors(
      {
        schemaId: SCHEMA_ID,
        experiments: [],
        cohorts: "yo",
      },
      ["instance.cohorts is not of a type(s) array"],
    );
  });

  it("validates a condition reference", async function () {
    await expectErrors(
      {
        schemaId: SCHEMA_ID,
        experiments: complexExperiment,
        cohorts: [
          {
            name: "unique test name",
            conditions: {
              all: [{ condition: "conditionName" }],
            },
            event: {
              type: "top20_free_9d",
            },
          },
        ],
      },
      [],
    );
  });

  it("validates a param reference", async function () {
    await expectErrors(
      {
        schemaId: SCHEMA_ID,
        experiments: complexExperiment,
        cohorts: [
          {
            name: "unique test name",
            conditions: {
              all: [
                {
                  fact: "blockedCount",
                  params: {
                    countryId: "widget",
                  },
                  operator: "greaterThan",
                  value: 100,
                },
              ],
            },
            event: {
              type: "someevent",
            },
          },
        ],
      },
      [],
    );
  });

  it("validates a path reference", async function () {
    await expectErrors(
      {
        schemaId: SCHEMA_ID,
        experiments: complexExperiment,
        cohorts: [
          {
            name: "unique test name",
            conditions: {
              all: [
                {
                  fact: "blockedCount",
                  path: "$.price",
                  params: {
                    productId: "widget",
                  },
                  operator: "greaterThan",
                  value: 100,
                },
              ],
            },
            event: {
              type: "someevent",
            },
          },
        ],
      },
      [],
    );
  });

  it("validates a fact to fact comparison", async function () {
    await expectErrors(
      {
        schemaId: SCHEMA_ID,
        experiments: complexExperiment,
        cohorts: [
          {
            name: "unique test name",
            conditions: {
              all: [
                {
                  fact: "installDate",
                  operator: "equal",
                  value: {
                    fact: "browserLanguage",
                  },
                },
              ],
            },
            event: {
              type: "someevent",
            },
          },
        ],
      },
      [],
    );
  });

  it("reports missing condition", async function () {
    await expectErrors(
      {
        schemaId: SCHEMA_ID,
        experiments: complexExperiment,
        cohorts: [
          {
            name: "unique test name",
            conditions: {},
            event: {
              type: "top20_free_9d",
            },
          },
        ],
      },
      ["Invalid rule 'cohort[0]'"],
    );
  });

  it("reports a bad fact as a warning", async function () {
    const data = {
      schemaId: SCHEMA_ID,
      experiments: complexExperiment,
      cohorts: [
        {
          name: "MAU Top 20 countries, free users, with install date older than 9 days and not an admin install type",
          conditions: {
            all: [
              {
                fact: "countyCode",
                operator: "multiple",
                value: ["US"],
              },
            ],
          },
          event: {
            type: "top20_free_9d",
          },
        },
      ],
    };
    const result = validateRemoteConfig(data);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual(["`countyCode` not a known fact"]);
  });

  it("reports a bad operator for fact as a warning", async function () {
    const data = {
      schemaId: SCHEMA_ID,
      experiments: complexExperiment,
      cohorts: [
        {
          name: "MAU Top 20 countries, free users, with install date older than 9 days and not an admin install type",
          conditions: {
            all: [
              {
                fact: "countryCode",
                operator: "multiple",
                value: ["US", "DE", "RO"],
              },
            ],
          },
          event: {
            type: "top20_free_9d",
          },
        },
      ],
    };
    const result = validateRemoteConfig(data);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([
      "`invalid operator multiple for fact: countryCode`",
    ]);
  });

  it("validates customFiltersCount, dynamicRuleCount, staticRuleCount and filterLists with valid operators", async function () {
    await expectErrors(
      {
        schemaId: SCHEMA_ID,
        experiments: complexExperiment,
        cohorts: [
          {
            name: "filter count cohort",
            conditions: {
              all: [
                {
                  fact: "customFiltersCount",
                  operator: "greaterThan",
                  value: 0,
                },
                {
                  fact: "dynamicRuleCount",
                  operator: "lessThanInclusive",
                  value: 100,
                },
                {
                  fact: "staticRuleCount",
                  operator: "equal",
                  value: 3,
                },
                {
                  fact: "filterLists",
                  operator: "contains",
                  value: "a3f9c2d1e4b5",
                },
              ],
            },
            event: { type: "filterCountCohort" },
          },
        ],
      },
      [],
    );
  });

  it("validates customAllowlistingFiltersCount with valid operators", async function () {
    const data = {
      schemaId: SCHEMA_ID,
      experiments: complexExperiment,
      cohorts: [
        {
          name: "allowlisting filters cohort",
          conditions: {
            all: [
              {
                fact: "customAllowlistingFiltersCount",
                operator: "greaterThanInclusive",
                value: 2,
              },
              {
                fact: "customAllowlistingFiltersCount",
                operator: "lessThanInclusive",
                value: 3,
              },
            ],
          },
          event: { type: "allowlistingFiltersCohort" },
        },
      ],
    };
    const result = validateRemoteConfig(data);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("validates blockedPerDay with valid operators", async function () {
    const data = {
      schemaId: SCHEMA_ID,
      experiments: complexExperiment,
      cohorts: [
        {
          name: "Blocks per day: 1-9",
          conditions: {
            all: [
              {
                fact: "blockedPerDay",
                operator: "greaterThanInclusive",
                value: 1,
              },
              {
                fact: "blockedPerDay",
                operator: "lessThan",
                value: 10,
              },
            ],
          },
          event: { type: "blocks_per_day_1_9" },
        },
      ],
    };
    expect(validateRemoteConfig(data)).toEqual({ errors: [], warnings: [] });
  });

  it("reports a date operator for blockedPerDay as a warning", async function () {
    const data = {
      schemaId: SCHEMA_ID,
      experiments: complexExperiment,
      cohorts: [
        {
          name: "Blocks per day: invalid",
          conditions: {
            all: [
              {
                fact: "blockedPerDay",
                operator: "withinLast",
                value: 86400000,
              },
            ],
          },
          event: { type: "blocks_per_day_invalid" },
        },
      ],
    };
    const result = validateRemoteConfig(data);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([
      "`invalid operator withinLast for fact: blockedPerDay`",
    ]);
  });

  it("validates activeDaysLast28 with numeric operators", async function () {
    const data = {
      schemaId: SCHEMA_ID,
      experiments: complexExperiment,
      cohorts: [
        {
          name: "occasional use cohort",
          conditions: {
            all: [
              {
                fact: "activeDaysLast28",
                operator: "greaterThanInclusive",
                value: 8,
              },
              {
                fact: "activeDaysLast28",
                operator: "lessThanInclusive",
                value: 20,
              },
              {
                fact: "activeDaysLast28",
                operator: "withinLast",
                value: 1,
              },
            ],
          },
          event: { type: "occasional_use" },
        },
      ],
    };
    const result = validateRemoteConfig(data);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([
      "`invalid operator withinLast for fact: activeDaysLast28`",
    ]);
  });

  it("validates the seen count facts with numeric operators", async function () {
    const countFacts = [
      "newTabsSeen",
      "onPageDialogsSeen",
      "reverseTrialRevealDialogsSeen",
      "reverseTrialEndDialogsSeen",
    ];
    const data = {
      schemaId: SCHEMA_ID,
      experiments: complexExperiment,
      cohorts: countFacts.map((fact) => ({
        name: `${fact} cohort`,
        conditions: {
          all: [
            { fact, operator: "equal", value: 2 },
            { fact, operator: "withinLast", value: 1 },
          ],
        },
        event: { type: `${fact}_2_3` },
      })),
    };
    const result = validateRemoteConfig(data);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual(
      countFacts.map(
        (fact) => `\`invalid operator withinLast for fact: ${fact}\``,
      ),
    );
  });

  it("validates the last seen date facts with relative time operators", async function () {
    const dateFacts = [
      "lastNewTabSeenDate",
      "lastOnPageDialogSeenDate",
      "lastReverseTrialDialogSeenDate",
    ];
    const data = {
      schemaId: SCHEMA_ID,
      experiments: complexExperiment,
      cohorts: dateFacts.map((fact) => ({
        name: `${fact} cohort`,
        conditions: {
          all: [
            { fact, operator: "olderThan", value: 86400000 },
            { fact, operator: "withinLast", value: 259200000 },
          ],
        },
        event: { type: `${fact}_1_3d` },
      })),
    };
    const result = validateRemoteConfig(data);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });
});
