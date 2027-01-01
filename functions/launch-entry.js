'use strict';

const existing = require('./launch-main');
const { grantLaunchPartnerAccess } = require('./launch-partner-grant');
const {
  sendAdminNotificationEmail,
  emailAdminOnNewUser,
  emailAdminOnNewProfile
} = require('./admin-notify-email');
const { verifySignupHuman } = require('./signup-human-check');

module.exports = {
  ...existing,
  grantLaunchPartnerAccess,
  sendAdminNotificationEmail,
  emailAdminOnNewUser,
  emailAdminOnNewProfile,
  verifySignupHuman
};
