'use strict';

const { isolateTestEnvironment, requireDisposableTestDatabase } = require('./disposable-test-database.cjs')

// Load before the first Prisma/pg import (also on direct tsx invocations).
requireDisposableTestDatabase(process.env.DATABASE_URL)
isolateTestEnvironment()
