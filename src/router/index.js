import { createRouter, createWebHistory } from 'vue-router'
import { pauseRendering, resumeRendering } from '@/components/Scene3D/index.js'
import Toast from '@/utils/toast.js'
import { invoke } from '@tauri-apps/api/core'
import { useCarStore } from '@/stores/car.js'
import MainLayout from '@/views/MainLayout.vue'
import ParallelDriving from '@/views/ParallelDriving.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'Cars',
      component: MainLayout,
      meta: { layout: 'main' }
    },
    {
      path: '/auto-drive',
      name: 'AutoDrive',
      component: MainLayout,
      meta: { layout: 'main' }
    },
    {
      path: '/control',
      name: 'Control',
      component: MainLayout,
      meta: { layout: 'main' }
    },
    {
      path: '/settings',
      name: 'Settings',
      component: MainLayout,
      meta: { layout: 'main' }
    },
    {
      path: '/parallel-driving',
      name: 'ParallelDriving',
      component: ParallelDriving,
      meta: { layout: 'parallel' }
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: { name: 'Cars' }
    }
  ],
})

// 路由守卫：智能控制Three.js渲染
router.beforeEach(async (to, from, next) => {
  try {
    const carStore = useCarStore()

    if (to.name === 'ParallelDriving') {
      const vehicleId = Number(to.query.vehicleId || carStore.selectedCarId)
      if (!Number.isInteger(vehicleId) || vehicleId < 1 || vehicleId > 255) {
        Toast.warning('车辆离线')
        return next(false)
      }

      const vehicleOnline = carStore.isVehicleOnline(vehicleId)
      if (!vehicleOnline) {
        Toast.warning(`车辆${vehicleId}离线`)
        return next(false)
      }

      try {
        const connected = await invoke('is_sandbox_connected')
        carStore.setSandboxConnected(connected)
        if (!connected) {
          Toast.warning('沙盘服务离线')
          return next(false)
        }
        if (!carStore.isVehicleOnline(vehicleId)) {
          Toast.warning(`车辆${vehicleId}离线`)
          return next(false)
        }
        await invoke('send_sandbox_control', { vehicleId })
      } catch (error) {
        Toast.warning(`发送进入平行驾驶指令失败: ${error}`)
        return next(false)
      }

      carStore.setVehicleReady(vehicleId, true)

      if (!carStore.isManualCameraEnabled(vehicleId)) {
        try {
          await window.socketManager.toggleVehicleCamera(vehicleId, true, { force: true })
          window.socketManager.markParallelOverride?.(vehicleId, true)
        } catch (error) {
          console.warn('进入平行驾驶时开启摄像头失败:', error)
        }
      }
    }
    // 从主界面切换到平行驾驶：暂停渲染
    if (from.meta?.layout === 'main' && to.meta?.layout === 'parallel') {
      // 确保pauseRendering函数存在且可调用
      if (typeof pauseRendering === 'function') {
        pauseRendering()
        console.debug('🛑 切换到平行驾驶，暂停Three.js渲染')
      }
    }
    // 从平行驾驶切换到主界面：恢复渲染
    else if (from.meta?.layout === 'parallel' && to.meta?.layout === 'main') {
      // 确保resumeRendering函数存在且可调用
      if (typeof resumeRendering === 'function') {
        resumeRendering()
        console.debug('▶️ 切换到主界面，恢复Three.js渲染')
      }

      const previousVehicleId = Number(from.query.vehicleId || window?.socketManager?.getSelectedVehicleId?.() || 0)
      if (previousVehicleId) {
        const manualEnabled = carStore.isManualCameraEnabled(previousVehicleId)
        if (!manualEnabled && window.socketManager?.hasParallelOverride?.(previousVehicleId)) {
          try {
            await window.socketManager.toggleVehicleCamera(previousVehicleId, false, { force: true })
          } catch (error) {
            console.warn('退出平行驾驶时关闭摄像头失败:', error)
          } finally {
            window.socketManager.markParallelOverride?.(previousVehicleId, false)
          }
        }
      }
    }
  } catch (error) {
    console.error('渲染控制失败:', error)
    // 即使渲染控制失败，也要继续路由导航
  }
  
  next()
})

export default router
