import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MeasurementUnitSettings } from "@/components/MeasurementUnitSettings";
import { t } from "@/lib/i18n";

describe("MeasurementUnitSettings", () => {
  it("renders Arabic labels with auto defaults (RTL language)", () => {
    render(
      <MeasurementUnitSettings
        lang="ar"
        distanceUnit="auto"
        areaUnit="auto"
        onDistanceChange={vi.fn()}
        onAreaChange={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(t("ar", "distanceUnit"))).toHaveValue("auto");
    expect(screen.getByLabelText(t("ar", "areaUnit"))).toHaveValue("auto");
    expect(screen.getByText(t("ar", "unitMetres"))).toBeTruthy();
    expect(screen.getByText(t("ar", "unitSquareKilometres"))).toBeTruthy();
  });

  it("renders French labels and reflects the current preferences", () => {
    render(
      <MeasurementUnitSettings
        lang="fr"
        distanceUnit="km"
        areaUnit="ha"
        onDistanceChange={vi.fn()}
        onAreaChange={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(t("fr", "distanceUnit"))).toHaveValue("km");
    expect(screen.getByLabelText(t("fr", "areaUnit"))).toHaveValue("ha");
  });

  it("distance and area selectors are independent", () => {
    const onDistanceChange = vi.fn();
    const onAreaChange = vi.fn();
    render(
      <MeasurementUnitSettings
        lang="fr"
        distanceUnit="auto"
        areaUnit="auto"
        onDistanceChange={onDistanceChange}
        onAreaChange={onAreaChange}
      />,
    );

    fireEvent.change(screen.getByLabelText(t("fr", "distanceUnit")), { target: { value: "m" } });
    expect(onDistanceChange).toHaveBeenCalledWith("m");
    expect(onAreaChange).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(t("fr", "areaUnit")), { target: { value: "km2" } });
    expect(onAreaChange).toHaveBeenCalledWith("km2");
    expect(onDistanceChange).toHaveBeenCalledTimes(1);
  });
});
