import { execSync } from "node:child_process";

export default function setup() {
  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: "postgresql://habitat:pg@localhost:5544/habitat_test" },
    stdio: "ignore",
  });
}
