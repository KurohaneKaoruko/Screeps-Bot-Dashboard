// 新增 Bot 面板时在这里注册，并把构建结果输出到 dist/<id>/。
export const bots = Object.freeze([
    {
        id: 'rosmarin',
        name: 'Rosmarin',
        subtitle: '指挥中心',
        description: '迷迭香 Bot · 运行总览、指令与实时控制台',
        path: '/rosmarin/',
        accent: '#c2d89a',
    },
    {
        id: 'nexus',
        name: 'Nexus',
        subtitle: 'Command Center',
        description: 'Nexus Bot · 房间管理、世界地图与市场',
        path: '/nexus/',
        accent: '#78a5ff',
    },
]);
