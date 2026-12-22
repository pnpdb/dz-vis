<template>
    <div class="floating-autodrive-panel">
        <div class="panel-header">
            <div class="panel-icon">
                <fa icon="robot"></fa>
            </div>
            <h2 class="panel-title">自动驾驶</h2>
        </div>

        <!-- 数据设置 -->
        <div class="form-group">
            <label class="form-label"> <fa icon="file" /> 数据设置</label>
            <div class="flex-item">
                <span>数据记录</span>
                <el-switch
                    v-model="dataRecord"
                    active-color="#13ce66"
                    inactive-color="#ff4949"
                    @change="handleDataRecordChange"
                ></el-switch>
            </div>
        </div>
        <!-- 自动驾驶出租车 -->
        <div class="form-group">
            <label class="form-label">
                <fa icon="taxi" /> 自动驾驶出租车</label
            >
            <div class="input-label">起点位置:</div>
            <div class="flex" style="gap: 8px; justify-content: flex-start;">
                <input
                    class="map-point-value"
                    placeholder="请在地图上选择起点"
                    readonly
                    v-model="carStore.taxi.startPoint"
                    style="flex: 3 1 0; min-width: 0; width: 0;"
                />

                <button class="btn btn-secondary btn-small btn-inline" :disabled="carStore.taxiSubmitting" @click="selectStartPoint">
                    <fa icon="map-marked-alt"></fa> 选择起点
                </button>
            </div>
            <div class="input-label">终点位置:</div>
            <div class="flex" style="gap: 8px; justify-content: flex-start;">
                <input
                    class="map-point-value"
                    placeholder="请在地图上选择终点"
                    readonly
                    v-model="carStore.taxi.endPoint"
                    style="flex: 3 1 0; min-width: 0; width: 0;"
                />
                <button class="btn btn-danger btn-small btn-inline" :disabled="carStore.taxiSubmitting" @click="selectEndPoint">
                    <fa icon="flag-checkered"></fa> 选择终点
                </button>
            </div>

            <div class="flex">
                <button class="btn btn-primary" :disabled="carStore.taxiSubmitting" @click="callTaxi">
                    <fa icon="car-side"></fa> {{ carStore.taxiSubmitting ? '派单中…' : '呼叫出租车' }}
                </button>
                <button class="btn btn-secondary btn-small" @click="clearTaxiSelection" style="margin-left: 8px;">
                    <fa icon="eraser"></fa> 清除选择
                </button>
            </div>
        </div>

        <!-- AVP自主代客泊车 -->
        <div class="form-group">
            <label class="form-label">
                <fa icon="parking" /> AVP自主代客泊车</label
            >
            <div class="input-label">选择车辆:</div>
            <div class="flex">
                <el-select v-choice-only v-model="parking.car" placeholder="请选择车辆">
                    <el-option
                        v-for="vehicle in carStore.carList"
                        :key="vehicle.id"
                        :label="vehicle.name"
                        :value="vehicle.id"
                    ></el-option>
                </el-select>
            </div>
            <div class="input-label">选择车位:</div>

            <div class="flex" style="gap: 8px; justify-content: flex-start;">
                <input
                    class="map-point-value"
                    placeholder="请在地图上选择停车位"
                    readonly
                    v-model="parking.point"
                    style="flex: 3 1 0; min-width: 0; width: 0;"
                />
                <button class="btn btn-secondary btn-small btn-inline" @click="selectParkingSpot">
                    <fa icon="map-marked-alt"></fa>
                    选择车位
                </button>
            </div>
            <button class="btn btn-primary" @click="startParking">
                <fa icon="parking"></fa> 我要泊车
            </button>
        </div>

        <!-- AVP取车 -->
        <div class="form-group">
            <label class="form-label"> <fa icon="key" /> AVP取车</label>
            <div class="input-label">选择车辆:</div>
            <div class="flex">
                <el-select v-choice-only v-model="pickup.car" placeholder="请选择车辆">
                    <el-option
                        v-for="vehicle in carStore.carList"
                        :key="vehicle.id"
                        :label="vehicle.name"
                        :value="vehicle.id"
                    ></el-option>
                </el-select>
            </div>

            <button class="btn btn-primary" @click="pickupCar">
                <fa icon="sign-in-alt"></fa> 我要取车
            </button>
        </div>
    </div>
    <el-dialog v-model="confirmSlot" title="确认车位选择" width="360px"
        append-to-body :close-on-click-modal="false" :close-on-press-escape="false" :show-close="false">
        确认选择 {{ pendingSlot }} 号车位？
        <template #footer>
            <el-button @click="confirmSlot = false">取消</el-button>
            <el-button type="primary" @click="commitSlot">确认</el-button>
        </template>
    </el-dialog>
</template>

<script setup>
import { ref, onMounted, watch } from 'vue';

import Toast from '@/utils/toast.js';
import { sendAndObserve, withDeadline } from '@/utils/taxiDispatch.js';
import { invoke } from '@tauri-apps/api/core';
import { useCarStore } from '@/stores/car.js';
import { socketManager } from '@/utils/socketManager.js';
import { 
    startPointSelectionMode, 
    stopPointSelectionMode,
    startParkingSlotSelectionMode,
    stopParkingSlotSelectionMode,
    createStartPointMarker, 
    createEndPointMarker,
    removeStartPointMarker,
    removeEndPointMarker,
    createTaxiMarkersForVehicle,
    getRoadSurfaceY
} from '@/components/Scene3D/index.js';
import { parkingSlotAt, modelToVehicleCoordinates, mapPoint } from '@/utils/coordinateTransform.js';

const carStore = useCarStore();

// 组件挂载时确保有选中的车辆并恢复出租车状态
onMounted(() => {
    // 如果没有选中车辆，尝试选择第一个
    if (!carStore.selectedCarId && carStore.carList.length > 0) {
        carStore.changeCarId(carStore.carList[0].id);
    }
    
    // 恢复出租车起点和终点标记（如果有的话）
    setTimeout(() => {
        if (carStore.taxi.startCoords) {
            const { x, z, modelY } = carStore.taxi.startCoords;
            createStartPointMarker(x, z, modelY ?? null);
            console.log(`恢复起点标记: (${x.toFixed(3)}, ${z.toFixed(3)})`);
        }
        
        if (carStore.taxi.endCoords) {
            const { x, z, modelY } = carStore.taxi.endCoords;
            createEndPointMarker(x, z, modelY ?? null);
            console.log(`🏁 恢复终点标记: (${x.toFixed(3)}, ${z.toFixed(3)})`);
        }
    }, 500); // 延迟确保3D场景已初始化
});

// 数据记录开关
const dataRecord = ref(false);

// 处理数据记录开关变化
const handleDataRecordChange = async (newValue) => {
    // 1. 获取当前选中的车辆
    const currentCarId = carStore.selectedCarId;
    
    // 2. 检查是否选择了车辆
    if (!currentCarId) {
        Toast.warning('请先选择车辆');
        // 回滚开关状态
        dataRecord.value = !newValue;
        return;
    }
    
    // 3. 检查该车辆是否在线
    const isOnline = socketManager.isVehicleConnected(currentCarId);
    
    if (!isOnline) {
        Toast.warning(`当前车辆${currentCarId}离线，请检查连接状态`);
        // 回滚开关状态
        dataRecord.value = !newValue;
        return;
    }
    
    // 4. 车辆在线，发送数据记录协议
    try {
        const result = await socketManager.sendDataRecording(currentCarId, newValue);
        
        // 5. 发送成功，显示成功Toast
        const statusText = newValue ? '开启' : '关闭';
        Toast.success(`数据记录${statusText}指令发送成功`);
        
    } catch (error) {
        // 6. 发送失败，显示失败Toast并回滚
        const statusText = newValue ? '开启' : '关闭';
        Toast.error(`数据记录${statusText}指令发送失败: ${error.message || error}`);
        
        // 回滚开关状态
        dataRecord.value = !newValue;
    }
};

// 出租车相关数据现在使用store管理，不需要本地状态

// 停车相关数据
const parking = ref({
    car: '',
    point: '',  // 显示文本
    slotId: null  // 实际车位编号（1或2）
});

// 取车相关数据
const pickup = ref({
    car: '',
});

// 呼叫出租车
const callTaxi = async () => {
    if (carStore.taxiSubmitting) return;
    const { startCoords, endCoords } = carStore.taxi;
    if (!startCoords || !endCoords) {
        Toast.warning('请先选择起点和终点位置');
        return;
    }
    carStore.taxiSubmitting = true;
    try {
        const sameSelection = () => carStore.taxi.startCoords === startCoords &&
            carStore.taxi.endCoords === endCoords;
        const settings = await withDeadline(invoke('get_app_settings'), 3000, null);
        if (!sameSelection()) return;
        if (!settings) {
            Toast.warning('读取派单设置超时，本次未发单');
            return;
        }
        const threshold = Number(settings.elevation_z_threshold ?? 0);
        const height = Math.max(startCoords.elevationZ ?? 0, endCoords.elevationZ ?? 0);
        const requireMultiLidar = startCoords.onDeck || endCoords.onDeck || height >= 0.06 ||
            (threshold > 0 && height >= threshold);

        // 车辆状态已经加过展示偏移，在同一坐标系内比较距离
        const startVehicleCoords = modelToVehicleCoordinates(startCoords.x, startCoords.z);
        const assignedVehicleId = carStore.findNearestIdleVehicle(
            startVehicleCoords.x, startVehicleCoords.y, { requireMultiLidar }
        );
        if (!assignedVehicleId) {
            const online = [...carStore.vehicles.entries()].filter(([, v]) => v.connection.isOnline);
            const details = online.map(([id, v]) => {
                const nav = v.state.navigation;
                const ride = carStore.getActiveTaxiRide(id);
                const pending = ride && Date.now() - ride.timestamp < 5000;
                const status = nav?.code === 10 ? '正在下客' :
                    pending && [1, 2].includes(nav?.code) ? '已派单，等待响应' : nav?.text || '状态未知';
                return String(id) + ' 号车' + status;
            });
            const reason = online.length === 0 ? '当前没有车辆在线' :
                (requireMultiLidar ? '需要空闲多线车，' : '暂无空闲车，') + details.join('，');
            Toast.warning(reason);
            console.warn('未派单', reason);
            return;
        }

        const finalStartCoords = startCoords.map ?? mapPoint(startCoords.x, startCoords.z);
        const finalEndCoords = endCoords.map ?? mapPoint(endCoords.x, endCoords.z);

        // 7. 生成订单ID
        const orderId = socketManager.generateOrderId();
        
        const navigationCode = () => carStore.getVehicleNavigationStatus(assignedVehicleId)?.code;
        carStore.dispatchingVehicleId = assignedVehicleId;
        const result = await sendAndObserve(() => socketManager.sendTaxiOrderToVehicle(
            orderId, assignedVehicleId,
            finalStartCoords.x, finalStartCoords.y, startCoords.elevationZ ?? 0,
            finalEndCoords.x, finalEndCoords.y, endCoords.elevationZ ?? 0
        ), navigationCode);

        if (result === 'unknown') {
            Toast.warning(assignedVehicleId + ' 号车派单结果未确认，请先查看车辆状态，勿重复派单');
            return;
        }
        if (sameSelection()) clearDraft();
        if (navigationCode() === 10) {
            Toast.info(assignedVehicleId + ' 号车已到达终点');
            return;
        }
        carStore.addActiveTaxiRide(assignedVehicleId, startCoords, endCoords, orderId);
        Toast.success(assignedVehicleId + (result === 'sent' ? ' 号车已派单，请等待车辆响应' : ' 号车已进入打车任务'));
        try {
            createTaxiMarkersForVehicle(assignedVehicleId, startCoords, endCoords);
        } catch (error) {
            console.warn('订单已发送，地图标记更新失败', orderId, error);
        }
    } catch (error) {
        Toast.error('派单失败，' + (error.message || error));
        console.error('派单失败', error);
    } finally {
        carStore.dispatchingVehicleId = null;
        carStore.taxiSubmitting = false;
    }
};

// 开始泊车
const startParking = async () => {
    const { car, slotId } = parking.value;
    if (!car) return Toast.warning('请先选择车辆');
    if (!socketManager.isVehicleConnected(car)) return Toast.warning(`${car}号车已离线`);

    const navigation = () => carStore.getVehicleNavigationStatus(car)?.code;
    const code = navigation();
    const ride = carStore.getActiveTaxiRide(car);
    if ([3, 4, 9, 10].includes(code) || carStore.dispatchingVehicleId === car ||
        (ride && Date.now() - ride.timestamp < 5000)) {
        return Toast.warning(`${car}号车正在执行接送客任务，本次泊车请求已忽略`);
    }
    if (![1, 2].includes(code)) {
        const state = carStore.getVehicleNavigationStatus(car)?.text || '状态未知';
        return Toast.warning(`${car}号车当前为${state}，本次泊车请求已忽略`);
    }
    if (carStore.parkingRequests.has(car)) return Toast.warning(`${car}号车正在等待泊车响应，请勿重复发送`);
    if (!slotId) return Toast.warning('请先选择车位');
    if (carStore.carList.find(v => v.vehicleId === car)?.lidarType === 'multi_tracked') {
        return Toast.warning('该车暂不支持自主代客泊车');
    }
    if (carStore.isParkingSlotOccupied(slotId)) return Toast.warning('该车位已被占用，请重新选择');

    // 只看本车发出请求后的状态，超时或断线均不重发
    carStore.parkingRequests.add(car);
    let stop;
    try {
        const progress = new Promise(resolve => {
            stop = watch([navigation, () => socketManager.isVehicleConnected(car)], ([next, online]) => {
                if (!online) resolve('changed');
                else if ([7, 13, 8].includes(next)) resolve('parking');
                else if (![0, 1, 2].includes(next)) resolve('changed');
            }, { flush: 'sync' });
        });
        const sent = socketManager.sendAvpParking(car, slotId).then(() => progress);
        const result = await withDeadline(Promise.race([sent, progress]), 5000, 'unknown');
        if (result === 'parking') Toast.success(`${car}号车已进入泊车流程`);
        else if (result === 'changed') Toast.warning(`${car}号车状态已变化，泊车未确认`);
        else Toast.warning(`${car}号车未确认泊车，请先检查车辆状态`);
    } catch (error) {
        Toast.error(`AVP泊车指令发送失败，请检查车辆状态，${error.message || error}`);
    } finally {
        stop?.();
        carStore.parkingRequests.delete(car);
    }
};

// 取车
const pickupCar = async () => {
    try {
        // 1. 检查是否选择了车辆
        if (!pickup.value.car) {
            Toast.warning('请先选择车辆');
            return;
        }

        // 2. 检查该车辆是否在线
        const isOnline = socketManager.isVehicleConnected(pickup.value.car);
        if (!isOnline) {
            Toast.warning('选中的车辆当前离线，无法执行取车操作');
            return;
        }

        // 3. 车辆在线，发送AVP取车指令
        const result = await socketManager.sendAvpPickup(pickup.value.car);
        
        // 4. 发送成功，显示成功Toast
        Toast.success('AVP取车指令发送成功，车辆正在执行取车');
        
        console.debug(`AVP取车指令发送成功 - 车辆: ${pickup.value.car}, 结果: ${result}`);
        
    } catch (error) {
        // 5. 发送失败，显示失败Toast
        Toast.error(`AVP取车指令发送失败: ${error.message || error}`);
        
        console.error('AVP取车指令发送失败:', error);
    }
};

// 选择起点
const selectStartPoint = () => {
    Toast.info('请在地图上点击选择起点位置');
    
    // 启动点选择模式
    startPointSelectionMode(({ x, y, z, onDeck }) => {
        // 结束选择模式
        stopPointSelectionMode();
        
        // 创建起点标记（使用模型坐标，包括Y坐标）
        const result = createStartPointMarker(x, z, y);
        if (result) {
            // 将模型坐标转换为车辆坐标系用于显示
            const vehicleCoords = mapPoint(x, z);
            
            // 计算高程 Z（点击位置的模型 Y 减去路面基准高度，地面=0，高架桥=实际高度）
            const roadY = getRoadSurfaceY();
            const rawElevation = Math.max(0, y - roadY);
            const elevationZ = onDeck ? rawElevation : 0;
            
            // 保存模型坐标到store（用于后续计算距离），同时保存实际模型Y用于精确放置图标
            carStore.setTaxiStartPoint(
                `X: ${vehicleCoords.x.toFixed(3)}m, Y: ${vehicleCoords.y.toFixed(3)}m, Z: ${elevationZ.toFixed(3)}m`, 
                { x, z, elevationZ, modelY: y, onDeck, map: vehicleCoords }
            );
            
            Toast.success('起点已选择');
            console.log(`起点 - 车辆坐标: (${vehicleCoords.x.toFixed(3)}, ${vehicleCoords.y.toFixed(3)}), 模型坐标: (${x.toFixed(3)}, ${z.toFixed(3)}), 高程Z: ${elevationZ.toFixed(3)}m`);
        } else {
            Toast.error('起点标记创建失败');
        }
    });
};

// 选择终点
const selectEndPoint = () => {
    Toast.info('请在地图上点击选择终点位置');
    
    // 启动点选择模式
    startPointSelectionMode(({ x, y, z, onDeck }) => {
        // 结束选择模式
        stopPointSelectionMode();
        
        // 创建终点标记（使用模型坐标，包括Y坐标）
        const result = createEndPointMarker(x, z, y);
        if (result) {
            // 将模型坐标转换为车辆坐标系用于显示
            const vehicleCoords = mapPoint(x, z);
            
            // 计算高程 Z
            const roadY = getRoadSurfaceY();
            const rawElevation = Math.max(0, y - roadY);
            const elevationZ = onDeck ? rawElevation : 0;
            
            // 保存模型坐标到store（用于后续计算距离），同时保存实际模型Y用于精确放置图标
            carStore.setTaxiEndPoint(
                `X: ${vehicleCoords.x.toFixed(3)}m, Y: ${vehicleCoords.y.toFixed(3)}m, Z: ${elevationZ.toFixed(3)}m`, 
                { x, z, elevationZ, modelY: y, onDeck, map: vehicleCoords }
            );
            
            Toast.success('终点已选择');
            console.log(`🏁 终点 - 车辆坐标: (${vehicleCoords.x.toFixed(3)}, ${vehicleCoords.y.toFixed(3)}), 模型坐标: (${x.toFixed(3)}, ${z.toFixed(3)}), 高程Z: ${elevationZ.toFixed(3)}m`);
        } else {
            Toast.error('终点标记创建失败');
        }
    });
};

const selectParkingSpot = () => {
    parking.value.slotId = null;
    parking.value.point = '';
    Toast.info('请在沙盘上点击选择停车位');
    
    // 启动车位选择模式
    startParkingSlotSelectionMode(async (position) => {
        // 停止选择模式
        stopParkingSlotSelectionMode();
        
        console.log('🅿️ 点击位置:', position);
        
        const slotId = parkingSlotAt(position.x, position.z);
        if (!slotId) {
            Toast.warning('请点击车位线以内的区域');
            return;
        }
        if (carStore.isParkingSlotOccupied(slotId)) {
            Toast.warning(`${slotId} 号车位已被占用，请重新选择`);
            return;
        }
        
        pendingSlot.value = slotId;
        confirmSlot.value = true;
    });
};

const pendingSlot = ref(null);
const confirmSlot = ref(false);
function commitSlot() {
    const slotId = pendingSlot.value;
    confirmSlot.value = false;
    if (!slotId || carStore.isParkingSlotOccupied(slotId)) {
        Toast.warning('车位已被占用，请重新选择');
        return;
    }
    parking.value.point = slotId + '号车位';
    parking.value.slotId = slotId;
    Toast.success('已选择' + slotId + '号车位');
}

// 只清除选点草稿，已发送的订单和车辆专属标记保留
const clearDraft = () => {
    carStore.clearTaxiPoints();
    for (const cleanup of [stopPointSelectionMode, removeStartPointMarker, removeEndPointMarker]) {
        try {
            cleanup();
        } catch (error) {
            console.warn('清理地图选点失败', error);
        }
    }
};

const clearTaxiSelection = () => {
    clearDraft();
    Toast.info('已清除起点和终点选择');
};

</script>

<style lang="scss" scoped>
.floating-autodrive-panel {
    padding: 25px;
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    position: relative;
    /* 🔧 触屏滚动支持 */
    touch-action: pan-y;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior-y: contain;
}

.panel-header {
    margin-bottom: 20px;
    padding-bottom: 15px;
    display: flex;
    align-items: center;
    gap: 12px;
    border-bottom: 2px solid rgba(0, 240, 255, 0.3);
    position: relative;
}

.panel-icon {
    width: 36px;
    height: 36px;
    font-size: 20px;
    color: var(--dark-bg);
    background: linear-gradient(135deg, var(--primary) 0%, var(--primary-dark) 100%);
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 0 15px rgba(0, 240, 255, 0.4);
}

.panel-title {
    font-family: 'Orbitron', sans-serif;
    font-size: 20px;
    font-weight: 700;
    color: var(--text-primary);
    background: linear-gradient(90deg, var(--primary), var(--primary-light));
    background-clip: text;
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    flex: 1;
}

.flex-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.flex {
    margin-bottom: 10px;
}
.input-label {
    min-width: 70px;
    color: var(--text-secondary);
    margin-bottom: 8px;
    font-size: 12px;
}
.map-point-value {
    flex: 1;
    min-height: 36px;
    padding: 8px 10px;
    box-sizing: border-box;
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid rgba(0, 240, 255, 0.3);
    border-radius: 6px;
    color: var(--text-primary);
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 滚动条样式 */
.floating-autodrive-panel::-webkit-scrollbar {
    width: 6px;
}

.floating-autodrive-panel::-webkit-scrollbar-track {
    background: rgba(255, 255, 255, 0.05);
    border-radius: 3px;
}

.floating-autodrive-panel::-webkit-scrollbar-thumb {
    background: linear-gradient(to bottom, 
        var(--primary), 
        var(--primary-dark)
    );
    border-radius: 3px;
    box-shadow: 0 0 5px rgba(0, 240, 255, 0.3);
}

.floating-autodrive-panel::-webkit-scrollbar-thumb:hover {
    box-shadow: 0 0 10px rgba(0, 240, 255, 0.5);
}
</style>
