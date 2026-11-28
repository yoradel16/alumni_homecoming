/* ==========================================================================
   MNHS Grand Alumni Homecoming — config.js
   Shared by both forms. Load before js/rsvp.js or js/register.js.
   ========================================================================== */

/* FORMS ENDPOINT: the Google Apps Script web app URL (ends in /exec). One
   script receives both forms and routes each by its formType ("guest" or
   "alumni") to its own Sheet tab. Script: apps-script/Code.gs.
   Setup and redeploy steps: README.md → "Forms setup". */
const FORMS_ENDPOINT = 'https://script.google.com/macros/s/AKfycbw1-ZKK3iIneTqYapzjnX9acyUw4BOBEEkEu5A_5zMws9QC2diIDWdjsRnJwLBOVxtr/exec';
