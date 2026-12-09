CREATE TABLE "PowerPlantLocation" (
    "id" SERIAL NOT NULL,
    "mainIsland" TEXT,
    "region" TEXT,
    "province" TEXT,
    "municipality" TEXT,
    "combined" TEXT,

    CONSTRAINT "PowerPlantLocation_pkey" PRIMARY KEY ("id")
);
