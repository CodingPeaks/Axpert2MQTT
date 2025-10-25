const QMOD = [
    "working_mode"
];

const QPIGS = [
    "grid_voltage",
    "grid_frequency",
    "ac_output_voltage",
    "ac_output_frequency",
    "ac_output_apparent_power",
    "ac_output_active_power",
    "output_load_percent",
    "bus_voltage",
    "battery_voltage",
    "battery_charging_current",
    "battery_capacity",
    "inverter_heat_sink_temperature",
    "pv1_input_current",
    "pv1_input_voltage",
    "battery_voltage_from_scc",
    "battery_discharge_current",
    "device_status",
    "battery_voltage_offset_for_fans_on",
    "eeprom_version",
    "pv1_charging_power",
    "device_status_2",
    "solar_feed_to_grid_status",
    "set_country_customized_regulation",
    "solar_feed_to_grid_power"
];

const QPIGS2 = [
    "pv2_input_current",
    "pv2_input_voltage",
    "pv2_charging_power",
];

const QET = [
    "total_generated_energy"
];

const QLT = [
    "total_output_load_energy"
];

const QED = [
    "generated_energy_today"
];

module.exports = { QMOD, QPIGS, QPIGS2, QET, QLT, QED }
