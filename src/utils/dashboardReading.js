// 车端速度有正负号，仪表显示大小，方向由挡位表示
export function speedMagnitude(value) {
    return Number.isFinite(value) ? Math.abs(value) : 0;
}

export function dashboardReading(vehicles, vehicleId) {
    const vehicle = vehicles.get(vehicleId);
    const connected = Boolean(vehicle?.connection.isOnline);
    const state = connected && vehicle.state.timestamp != null ? vehicle.state : null;
    return {
        connected,
        speed: state ? speedMagnitude(state.speed) : null,
        position: state?.position ?? null,
        steering: Math.max(-540, Math.min(540, state?.steeringAngle ?? 0)),
        battery: Math.max(0, Math.min(100, Math.round(state?.battery ?? 0))),
        gear: state?.gear ?? '--',
    };
}
