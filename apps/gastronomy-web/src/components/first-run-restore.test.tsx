import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BootstrapDto, LicenseStatusDto } from "@gastronomy/contracts";
import { FirstRunRestore, firstRunRestoreKey, shouldOfferFirstRunRestore } from "./first-run-restore";

const data = { canOfferFirstRunRestore: true } as unknown as BootstrapDto;
const license = { installationId: "install-1", businessSession: "SIGNED_IN" } as LicenseStatusDto;
const storage = (value: string | null = null) => ({ getItem: () => value });

describe("first-run restore offer", () => {
  it("is restricted to a flagged virgin install in an enabled signed-in session", () => {
    expect(shouldOfferFirstRunRestore(data, license, false, storage())).toBe(true);
    expect(shouldOfferFirstRunRestore({ ...data, canOfferFirstRunRestore: false } as unknown as BootstrapDto, license, false, storage())).toBe(false);
    expect(shouldOfferFirstRunRestore(data, { ...license, businessSession: "SIGNED_OUT" } as LicenseStatusDto, false, storage())).toBe(false);
    expect(shouldOfferFirstRunRestore(data, license, true, storage())).toBe(false);
    expect(shouldOfferFirstRunRestore(data, license, false, storage("1"))).toBe(false);
  });

  it("stores completion under the installation identity", () => {
    expect(firstRunRestoreKey("install-1")).toBe("gastronomy.first-run-restore.v1.install-1");
  });

  it("explains replacement, license exclusion and source PIN after restore", () => {
    const html = renderToStaticMarkup(createElement(FirstRunRestore, { installationId: "install-1", onChooseNewBusiness() {} }));
    expect(html).toContain('data-testid="first-run-restore-choice"');
    expect(html).toContain('data-testid="first-run-restore-pin"');
    expect(html).toContain("reemplaza los datos");
    expect(html).toContain("la licencia no se transfiere");
    expect(html).toContain("PIN que tenía el negocio en esa copia");
  });
});
