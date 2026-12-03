'use strict'

// Some test entry points choose a dedicated fixture variable instead of DATABASE_URL.
require('./disposable-test-database.cjs').isolateTestEnvironment()
