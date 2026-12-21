export default defineAppConfig({
  pages: [
    'pages/home/index',
    'pages/timeline/index',
    'pages/stats/index',
    'pages/settings/index',
    'pages/login/index',
    'pages/family/index',
    'pages/join/index',
    'pages/baby/index',
    'pages/quick-records/index',
  ],
  window: {
    backgroundColor: '#fffbf5',
    backgroundTextStyle: 'dark',
    navigationBarBackgroundColor: '#fffbf5',
    navigationBarTitleText: 'Baby Feed',
    navigationBarTextStyle: 'black',
  },
  tabBar: {
    color: '#7a6659',
    selectedColor: '#f27457',
    backgroundColor: '#ffffff',
    borderStyle: 'white',
    list: [
      { pagePath: 'pages/home/index', text: '今日', iconPath: 'assets/home.png', selectedIconPath: 'assets/home-on.png' },
      { pagePath: 'pages/timeline/index', text: '时间轴', iconPath: 'assets/time.png', selectedIconPath: 'assets/time-on.png' },
      { pagePath: 'pages/stats/index', text: '统计', iconPath: 'assets/stats.png', selectedIconPath: 'assets/stats-on.png' },
      { pagePath: 'pages/family/index', text: '家庭', iconPath: 'assets/family.png', selectedIconPath: 'assets/family-on.png' },
      { pagePath: 'pages/settings/index', text: '设置', iconPath: 'assets/settings.png', selectedIconPath: 'assets/settings-on.png' },
    ],
  },
})
