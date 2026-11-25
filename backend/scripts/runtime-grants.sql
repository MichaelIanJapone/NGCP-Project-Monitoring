\set ON_ERROR_STOP on

GRANT USAGE ON SCHEMA public TO :"runtime_role";

GRANT SELECT ON
  "User", "Session", "PasswordReset", "TeamMembership", "Assignment", "Audit",
  "Plant", "PlantType", "Location", "GeaStatus", "ConnectionStatus",
  "PlantLocationsLink", "TdpProject", "TdpComponent", "ConnectionRequirement",
  "Personnel", "Otca", "OtcaPlantsLink", "Study", "StudyPlantsLink",
  "Substation", "Voltage", "Provider", "ConnectionCategory",
  "Memo", "MemoType", "MemoPlantsLink", "MemoTypesLink", "MemoLetter", "LetterReview",
  "ActivityEvent"
TO :"runtime_role";

GRANT INSERT ON
  "User", "Session", "PasswordReset", "TeamMembership", "Assignment", "Audit",
  "Plant", "PlantLocationsLink", "Memo", "MemoPlantsLink", "MemoTypesLink", "MemoLetter", "LetterReview",
  "Otca", "OtcaPlantsLink", "Study", "StudyPlantsLink", "TdpProject", "TdpComponent", "ConnectionRequirement",
  "ActivityEvent"
TO :"runtime_role";

GRANT UPDATE ON
  "User", "PasswordReset", "TeamMembership", "Assignment", "Plant", "Otca", "Study", "Memo", "MemoLetter",
  "TdpProject", "TdpComponent", "ConnectionRequirement"
TO :"runtime_role";

GRANT DELETE ON "Session", "PasswordReset", "PlantLocationsLink", "OtcaPlantsLink", "StudyPlantsLink", "MemoPlantsLink", "MemoTypesLink" TO :"runtime_role";

