import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Unit tests only: every test mocks its collaborators (auth, API, app shell) itself.
afterEach(() => {
  cleanup();
});
