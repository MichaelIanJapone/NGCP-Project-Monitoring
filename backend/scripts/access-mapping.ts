type Field =
  | { name: string; type: number }
  | { name: string; parent: string; many: boolean };

export const mapping: Record<string, { table: string; fields: Record<string, Field> }> = {
  "connectionCategory": {
    "table": "Categories of Grid Connection",
    "fields": {
      "Categories": {
        "name": "categories",
        "type": 10
      }
    }
  },
  "geaStatus": {
    "table": "GEA Status",
    "fields": {
      "GEA Status": {
        "name": "geaStatus",
        "type": 10
      }
    }
  },
  "memoType": {
    "table": "Memo Request Type",
    "fields": {
      "Memo Type": {
        "name": "memoType",
        "type": 10
      }
    }
  },
  "regionDistrict": {
    "table": "NGCP Region-District",
    "fields": {
      "Region District": {
        "name": "regionDistrict",
        "type": 10
      },
      "NGCP AREA": {
        "name": "ngcpArea",
        "type": 10
      }
    }
  },
  "voltage": {
    "table": "Power Plant Connection Voltage Level",
    "fields": {
      "Voltage Level": {
        "name": "voltageLevel",
        "type": 10
      }
    }
  },
  "location": {
    "table": "Power Plant Location",
    "fields": {
      "Main Island": {
        "name": "mainIsland",
        "type": 10
      },
      "Region": {
        "name": "region",
        "type": 10
      },
      "Province": {
        "name": "province",
        "type": 10
      },
      "Municipality": {
        "name": "municipality",
        "type": 10
      },
      "Combined": {
        "name": "combined",
        "type": 10
      }
    }
  },
  "plantType": {
    "table": "Power Plant Type",
    "fields": {
      "Plant Type": {
        "name": "plantType",
        "type": 10
      },
      "Plant Classification": {
        "name": "plantClassification",
        "type": 10
      }
    }
  },
  "provider": {
    "table": "SIS Third Party Provider",
    "fields": {
      "QSP Name": {
        "name": "qspName",
        "type": 10
      }
    }
  },
  "personnel": {
    "table": "SISD Personnel",
    "fields": {
      "Full Name": {
        "name": "name",
        "type": 10
      },
      "Designation": {
        "name": "designation",
        "type": 10
      },
      "Group": {
        "name": "group",
        "type": 109
      }
    }
  },
  "connectionStatus": {
    "table": "Status of Power Plant Connection (EDD)",
    "fields": {
      "Classification": {
        "name": "classification",
        "type": 10
      }
    }
  },
  "tdpProject": {
    "table": "TDP Mother Project List",
    "fields": {
      "Grid Area": {
        "name": "gridArea",
        "type": 10
      },
      "Transmission Development Project Name": {
        "name": "name",
        "type": 10
      },
      "ERC Status": {
        "name": "ercStatus",
        "type": 10
      },
      "Estimated Target Completion": {
        "name": "etc",
        "type": 8
      }
    }
  },
  "substation": {
    "table": "NGCP Substation",
    "fields": {
      "Grid": {
        "name": "grid",
        "type": 10
      },
      "Substation Name": {
        "name": "substationName",
        "type": 10
      },
      "NGCP Region-District": {
        "name": "region",
        "parent": "regionDistrict",
        "many": false
      },
      "Province": {
        "name": "location",
        "parent": "location",
        "many": false
      },
      "Substation Status": {
        "name": "substationStatus",
        "type": 10
      }
    }
  },
  "plant": {
    "table": "Power Plant List",
    "fields": {
      "Project Name as per DOE File": {
        "name": "name",
        "type": 10
      },
      "Company Name": {
        "name": "company",
        "type": 10
      },
      "Plant Type": {
        "name": "type",
        "parent": "plantType",
        "many": false
      },
      "Rated MWac Capacity as per DOE File": {
        "name": "ratedMwacCapacityAsPerDoeFile",
        "type": 4
      },
      "Plant Location": {
        "name": "locations",
        "parent": "location",
        "many": true
      },
      "Target Commercial Operation Date (COD) as per DOE File": {
        "name": "doeTargetCod",
        "type": 8
      },
      "Plant Status": {
        "name": "plantStatus",
        "type": 10
      },
      "Plant Completion (%)": {
        "name": "completionPercent",
        "type": 20
      },
      "Latest COD": {
        "name": "latestCod",
        "type": 8
      },
      "Included in DOE Task Force 200 Projects": {
        "name": "includedInDoeTaskForce200Projects",
        "type": 10
      },
      "GEA Status": {
        "name": "gea",
        "parent": "geaStatus",
        "many": false
      },
      "DOE Status": {
        "name": "doeStatus",
        "type": 10
      },
      "Planning Risk Status": {
        "name": "planningRiskStatus",
        "type": 10
      },
      "Plant Connection Status (EDD)": {
        "name": "connectionStatus",
        "parent": "connectionStatus",
        "many": false
      },
      "Group Implementor": {
        "name": "groupImplementor",
        "type": 10
      }
    }
  },
  "tdpComponent": {
    "table": "TDP Project Component",
    "fields": {
      "Project Component Name": {
        "name": "name",
        "type": 10
      },
      "TDP Mother Project": {
        "name": "project",
        "parent": "tdpProject",
        "many": false
      },
      "Estimated Target Completion of Project Component": {
        "name": "etc",
        "type": 8
      },
      "Precon Activities (%)": {
        "name": "preconActivities",
        "type": 4
      },
      "Construction Completion (%)": {
        "name": "constructionCompletion",
        "type": 4
      },
      "Remarks": {
        "name": "remarks",
        "type": 10
      }
    }
  },
  "study": {
    "table": "OTCA (SIS-FS Stage) List",
    "fields": {
      "SIS ID": {
        "name": "sisCode",
        "type": 10
      },
      "Target Start Date in OOS": {
        "name": "targetStartDateInOos",
        "type": 8
      },
      "SIS Engineer in Charge": {
        "name": "engineer",
        "parent": "personnel",
        "many": false
      },
      "SIS Creator Type": {
        "name": "sisCreatorType",
        "type": 10
      },
      "QSP Name": {
        "name": "provider",
        "parent": "provider",
        "many": false
      },
      "SIS Report Type": {
        "name": "sisReportType",
        "type": 10
      },
      "Power Plant Name": {
        "name": "plants",
        "parent": "plant",
        "many": true
      },
      "Power Plant Name (As Reflected in the SIS Report)": {
        "name": "powerPlantNameAsReflectedInTheSisReport",
        "type": 10
      },
      "Plant Capacity in MWac (As Reflected in the SIS Report)": {
        "name": "plantCapacityInMwacAsReflectedInTheSisReport",
        "type": 10
      },
      "Actual Start Date of SIS Engineer": {
        "name": "actualStartDateOfSisEngineer",
        "type": 8
      },
      "Final Submission Date of QSP": {
        "name": "finalSubmissionDateOfQsp",
        "type": 8
      },
      "SIS Submission Date for Review": {
        "name": "sisSubmissionDateForReview",
        "type": 8
      },
      "SIS DASH Uploading Date": {
        "name": "sisDashUploadingDate",
        "type": 8
      },
      "SIS DASH Link": {
        "name": "sisDashLink",
        "type": 12
      },
      "SIS Released Date to RRA": {
        "name": "sisReleasedDateToRra",
        "type": 8
      },
      "SIS Stop Date": {
        "name": "sisStopDate",
        "type": 8
      },
      "SIS Resume Date": {
        "name": "sisResumeDate",
        "type": 8
      },
      "SIS Document Link": {
        "name": "sisDocumentLink",
        "type": 12
      },
      "SIS Status": {
        "name": "status",
        "type": 10
      },
      "SIS Report Counter": {
        "name": "sisReportCounter",
        "type": 10
      },
      "SIS OTCA Counter": {
        "name": "sisOtcaCounter",
        "type": 10
      },
      "Categories of Grid Connection Requirement": {
        "name": "category",
        "parent": "connectionCategory",
        "many": false
      },
      "FS Status": {
        "name": "fsStatus",
        "type": 10
      }
    }
  },
  "otca": {
    "table": "OTCA (PASS COTA-COTA Stage) List",
    "fields": {
      "OTCA Number": {
        "name": "number",
        "type": 4
      },
      "OTCA Status": {
        "name": "status",
        "type": 10
      },
      "OTCA/EVOSS Application Date": {
        "name": "applicationDate",
        "type": 8
      },
      "PASS COTA Engineer": {
        "name": "engineer",
        "parent": "personnel",
        "many": false
      },
      "Power Plant Name": {
        "name": "plants",
        "parent": "plant",
        "many": true
      },
      "Power Plant Name (As Applied)": {
        "name": "powerPlantNameAsApplied",
        "type": 10
      },
      "Plant Capacity in MWac (As Applied)": {
        "name": "plantCapacityInMwacAsApplied",
        "type": 4
      },
      "Target Commercial Operation Date (As Applied)": {
        "name": "targetCommercialOperationDateAsApplied",
        "type": 8
      },
      "Plant's Location Lattitude": {
        "name": "plantSLocationLattitude",
        "type": 20
      },
      "Plant's Location Longitude": {
        "name": "plantSLocationLongitude",
        "type": 20
      },
      "NGCP Substation Connection": {
        "name": "substation",
        "parent": "substation",
        "many": false
      },
      "Voltage Level": {
        "name": "voltage",
        "parent": "voltage",
        "many": false
      },
      "Method of Connection": {
        "name": "methodOfConnection",
        "type": 10
      },
      "Connection Configuration": {
        "name": "connectionConfiguration",
        "type": 10
      },
      "Proposed Connection Scheme": {
        "name": "proposedConnectionScheme",
        "type": 10
      },
      "Active PASS Deadline": {
        "name": "activePassDeadline",
        "type": 8
      },
      "COTA Start Date": {
        "name": "cotaStartDate",
        "type": 8
      },
      "COTA Stop Date": {
        "name": "cotaStopDate",
        "type": 8
      },
      "COTA Resume Date": {
        "name": "cotaResumeDate",
        "type": 8
      },
      "COTA Submission Date for Review": {
        "name": "cotaSubmissionDateForReview",
        "type": 8
      },
      "COTA DASH Uploading Date": {
        "name": "cotaDashUploadingDate",
        "type": 8
      },
      "COTA DASH Link": {
        "name": "cotaDashLink",
        "type": 12
      },
      "COTA Released Date to RRA": {
        "name": "cotaReleasedDateToRra",
        "type": 8
      },
      "COTA Document Link": {
        "name": "cotaDocumentLink",
        "type": 12
      },
      "COTA Status": {
        "name": "cotaStatus",
        "type": 10
      },
      "COTA Counter Status": {
        "name": "cotaCounterStatus",
        "type": 10
      },
      "Proceed to SIS Stage": {
        "name": "proceedToSisStage",
        "type": 10
      },
      "SIS Stage": {
        "name": "study",
        "parent": "study",
        "many": false
      }
    }
  },
  "connectionRequirement": {
    "table": "Grid Connection Requirements",
    "fields": {
      "SIS Report": {
        "name": "study",
        "parent": "study",
        "many": false
      },
      "Details of Grid Connection Requirements": {
        "name": "detailsOfGridConnectionRequirements",
        "type": 10
      },
      "Equivalent TDP Project Components": {
        "name": "component",
        "parent": "tdpComponent",
        "many": false
      }
    }
  },
  "memo": {
    "table": "Memo Request Lists",
    "fields": {
      "Memo Title": {
        "name": "title",
        "type": 10
      },
      "Project Involved": {
        "name": "plants",
        "parent": "plant",
        "many": true
      },
      "Memo Request Type": {
        "name": "types",
        "parent": "memoType",
        "many": true
      },
      "Assigned Engineer": {
        "name": "engineer",
        "parent": "personnel",
        "many": false
      },
      "Date Assigned": {
        "name": "dateAssigned",
        "type": 8
      },
      "Date Started by Engineer": {
        "name": "dateStartedByEngineer",
        "type": 8
      },
      "Date Submission for Review": {
        "name": "dateSubmissionForReview",
        "type": 8
      },
      "Date Uploaded to DASH": {
        "name": "dateUploadedToDash",
        "type": 8
      },
      "DASH Link": {
        "name": "dashLink",
        "type": 12
      },
      "Date Forwarded to RRA": {
        "name": "dateForwardedToRra",
        "type": 8
      },
      "Memo Copy Link": {
        "name": "memoCopyLink",
        "type": 12
      },
      "Memo Status": {
        "name": "status",
        "type": 10
      },
      "Memo Counter": {
        "name": "memoCounter",
        "type": 10
      },
      "Details of Approved Interim Connection": {
        "name": "detailsOfApprovedInterimConnection",
        "type": 10
      },
      "Estimated Target Completion of Interim Connection": {
        "name": "estimatedTargetCompletionOfInterimConnection",
        "type": 8
      },
      "New Target COD/ETC": {
        "name": "newTargetCodEtc",
        "type": 8
      },
      "Remarks": {
        "name": "remarks",
        "type": 10
      }
    }
  }
};

