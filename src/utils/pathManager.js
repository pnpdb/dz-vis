/**
 * 全局路径管理器
 * 管理哪些车辆开启了路径显示功能
 */

import { ref } from 'vue';
import { createLogger } from './logger.js';
import eventBus, { EVENTS } from './eventBus.js';
import { invoke } from '@tauri-apps/api/core';
import { getCoordinateOffset, vehicleToModelCoordinates } from './coordinateTransform.js';
import { getRoadSurfaceY } from '@/components/Scene3D/index.js';
import { warn as plWarn, error as plError } from '@tauri-apps/plugin-log';

const pendingPaths = new Map();
const logger = createLogger('PathManager');

// 保存当前开启路径显示的车辆ID集合（全局状态）
export const pathEnabledVehicles = ref(new Set());

/**
 * 检查车辆是否开启了路径显示
 * @param {number} vehicleId - 车辆ID
 * @returns {boolean}
 */
export function isPathEnabled(vehicleId) {
    return pathEnabledVehicles.value.has(vehicleId);
}

/**
 * 添加车辆到路径显示列表
 * @param {number} vehicleId - 车辆ID
 */
export function enablePath(vehicleId) {
    pathEnabledVehicles.value.add(vehicleId);
    logger.info(`车辆 ${vehicleId} 已开启路径显示`);
}

/**
 * 从路径显示列表中移除车辆
 * @param {number} vehicleId - 车辆ID
 */
export function disablePath(vehicleId) {
    pathEnabledVehicles.value.delete(vehicleId);
    pendingPaths.delete(vehicleId);
    logger.info(`车辆 ${vehicleId} 已关闭路径显示`);
    
    // 发送事件清除该车辆的路径
    eventBus.emit('vehicle-path-clear', { vehicleId });
}

/**
 * 清空所有车辆的路径显示
 */
export function clearAllPaths() {
    const vehicleIds = Array.from(pathEnabledVehicles.value);
    pathEnabledVehicles.value.clear();
    pendingPaths.clear();
    logger.info(`已清空所有车辆的路径显示`);
    
    // 发送事件清除所有路径
    vehicleIds.forEach(vehicleId => {
        eventBus.emit('vehicle-path-clear', { vehicleId });
    });
}

/**
 * 批量添加车辆到路径显示列表
 * @param {Array<number>} vehicleIds - 车辆ID数组
 */
export function enablePaths(vehicleIds) {
    vehicleIds.forEach(id => pathEnabledVehicles.value.add(id));
    logger.info(`批量开启路径显示 - ${vehicleIds.length} 辆车`);
}

/**
 * 处理车辆路径更新事件（从0x0003协议）
 * @param {Object} payload - 事件载荷
 * @param {number} retryCount - 重试次数（内部使用）
 */
export async function handleVehiclePathUpdate(payload, retryCount = 0) {
    const { vehicleId, pathFileIds = [], color, timestamp } = payload;
    if (!isPathEnabled(vehicleId)) return;
    const request = Symbol();
    pendingPaths.set(vehicleId, request);
    const current = () => pendingPaths.get(vehicleId) === request;
    try {
        
        logger.info(`处理车辆路径更新 - 车辆: ${vehicleId}, 路径编号: [${pathFileIds.join(', ')}]`);
        
        if (!pathFileIds.length) throw new Error('路径编号为空');

        // 获取当前的坐标偏移量
        const offset = getCoordinateOffset();
        
        // 调用Rust命令获取合并的路径数据（已应用偏移）
        const load = () => invoke('get_merged_path_data', {
            pathIds: pathFileIds,
            offsetX: offset.x,
            offsetY: offset.y
        });
        let result;
        try {
            result = await load();
        } catch (err) {
            // 开发时新增路线文件，正在运行的后端可能还保留启动时的路网
            if (!current() || !String(err).includes('缺少路径文件')) throw err;
            await invoke('reload_all_paths');
            if (!current()) return;
            result = await load();
        }

        if (!current()) return;
        if (!result.success || !result.points?.length) throw new Error(result.message || '路径数据为空');

        logger.info(`成功获取车辆 ${vehicleId} 的路径数据 - ${result.point_count} 个点`);
        
        // 获取道路表面高度
        const roadY = getRoadSurfaceY();
        
        // 关键修复：如果沙盘未加载完成（roadY为0），延迟绘制路径
        if (roadY === 0) {
            const maxRetries = 5; // 最多重试5次
            
            if (retryCount >= maxRetries) {
                await plError(`[PathManager] 车辆 ${vehicleId} 路径绘制失败: 沙盘模型加载超时（已重试${retryCount}次）`);
                logger.error(`车辆 ${vehicleId} 路径绘制失败：沙盘模型加载超时（已重试${retryCount}次）`);
                logger.error(`   建议检查沙盘模型是否正确加载`);
                return;
            }
            
            const delayMs = 500 + retryCount * 200; // 逐步增加延迟时间
            await plWarn(`[PathManager] 车辆 ${vehicleId} 路径绘制被延迟: 沙盘模型未完全加载，地面高度为0，将在${delayMs}ms后重试（第${retryCount + 1}/${maxRetries}次）`);
            logger.warn(`车辆 ${vehicleId} 路径绘制被延迟：沙盘模型未完全加载，地面高度为0`);
            logger.info(`   将在${delayMs}ms后重试（第${retryCount + 1}/${maxRetries}次）`);
            
            // 延迟后重试
            setTimeout(() => {
                logger.info(`重试车辆 ${vehicleId} 的路径绘制（第${retryCount + 1}次）...`);
                if (current()) handleVehiclePathUpdate(payload, retryCount + 1);
            }, delayMs);
            return;
        }
        
        // 如果是重试成功，输出成功信息
        if (retryCount > 0) {
            logger.info(`车辆 ${vehicleId} 路径绘制重试成功（第${retryCount}次重试后）`);
        }
        
        // 将路径点转换为模型坐标系（包含高架桥高度）
        const modelPoints = result.points.map(point => {
            // point已经包含了偏移量，直接转换为模型坐标
            const modelCoords = vehicleToModelCoordinates(point.x, point.y);
            
            const elevation = point.z ?? 0;
            return {
                x: modelCoords.x,
                elevation,
                y: roadY + elevation + 0.01,
                z: modelCoords.z
            };
        });
        
        // 发送事件给Scene3D进行绘制
        eventBus.emit('vehicle-path-draw', {
            vehicleId,
            pathPoints: modelPoints,
            color: color, // 传递车辆颜色（可能为 null，pathRenderer 会使用默认颜色）
            timestamp
        });
        
    } catch (error) {
        if (!current()) return;
        eventBus.emit('vehicle-path-clear', { vehicleId });
        await plError(`[PathManager] 处理车辆路径更新失败: ${error?.message ?? error ?? '未知错误'}`);
        await plError(`[PathManager] 错误堆栈: ${error?.stack || '无堆栈信息'}`);
        logger.error(`处理车辆路径更新失败:`, error);
        logger.error(`错误详情: ${error.message || '未知错误'}`);
        logger.error(`错误堆栈:`, error?.stack || '无堆栈信息');
    }
}

/**
 * 处理车辆断开连接
 * @param {Object} payload - 事件载荷 {carId, isConnected}
 */
function handleVehicleDisconnect(payload) {
    const { carId, isConnected } = payload;
    
    // 只处理断开连接的情况
    if (isConnected) {
        return;
    }
    
    // 如果该车辆的路径正在显示，则清除
    if (isPathEnabled(carId)) {
        logger.info(`车辆 ${carId} 断开连接，清除其路径`);
        disablePath(carId);
    }
}

/**
 * 初始化路径管理器
 * 监听车辆路径更新和连接状态事件
 */
export function initPathManager() {
    logger.info('初始化路径管理器...');
    
    // 监听车辆路径更新事件（来自socketManager）
    eventBus.on(EVENTS.VEHICLE_PATH_UPDATE, handleVehiclePathUpdate);
    
    // 监听车辆连接状态变化事件
    eventBus.on(EVENTS.VEHICLE_CONNECTION_STATUS, handleVehicleDisconnect);
    
    logger.info('路径管理器初始化完成');
}

/**
 * 销毁路径管理器
 * 移除事件监听
 */
export function destroyPathManager() {
    eventBus.off(EVENTS.VEHICLE_PATH_UPDATE, handleVehiclePathUpdate);
    eventBus.off(EVENTS.VEHICLE_CONNECTION_STATUS, handleVehicleDisconnect);
    logger.info('路径管理器已销毁');
}

export default {
    pathEnabledVehicles,
    isPathEnabled,
    enablePath,
    disablePath,
    clearAllPaths,
    enablePaths,
    handleVehiclePathUpdate,
    initPathManager,
    destroyPathManager
};

