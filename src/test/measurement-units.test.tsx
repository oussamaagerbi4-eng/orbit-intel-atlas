import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MeasurementUnitSettings } from "@/components/MeasurementUnitSettings";
import { t } from "@/lib/i18n";

describe("MeasurementUnitSettings", () => {
  it("renders Arabic labels with auto defaults (RTL language)", async () => {
    render(
      <MeasurementUnitSettings
        lang="ar"
        distanceUnit="auto"
        areaUnit="auto"
        onDistanceChange={vi.fn()}
        onAreaChange={vi.fn()}
      />,
    );
    expect(screen.getByLabelText(t("ar", "distanceUnit"))).toHaveTextContent(t("ar", "unitAuto"));
    expect(screen.getByLabelText(t("ar", "areaUnit"))).toHaveTextContent(t("ar", "unitAuto"));
    fireEvent.click(screen.getByLabelText(t("ar", "distanceUnit")));
    expect(await screen.findByText(t("ar", "unitMetres"))).toBeTruthy();
    fireEvent.click(screen.getByLabelText(t("ar", "areaUnit")));
    expect(await screen.findByText(t("ar", "unitSquareKilometres"))).toBeTruthy();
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
    expect(screen.getByLabelText(t("fr", "distanceUnit"))).toHaveTextContent(
      t("fr", "unitKilometres"),
    );
    expect(screen.getByLabelText(t("fr", "areaUnit"))).toHaveTextContent(t("fr", "unitHectares"));
  });

  it("distance and area selectors are independent", async () => {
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

    fireEvent.click(screen.getByLabelText(t("fr", "distanceUnit")));
    fireEvent.click(await screen.findByRole("option", { name: t("fr", "unitMetres") }));
    expect(onDistanceChange).toHaveBeenCalledWith("m");
    expect(onAreaChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText(t("fr", "areaUnit")));
    fireEvent.click(await screen.findByRole("option", { name: t("fr", "unitSquareKilometres") }));
    expect(onAreaChange).toHaveBeenCalledWith("km2");
    expect(onDistanceChange).toHaveBeenCalledTimes(1);
  });
});
