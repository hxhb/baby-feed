export default defineAppConfig({
  pages: [
    'pages/home/index',
    'pages/timeline/index',
    'pages/stats/index',
    'pages/settings/index',
    'pages/login/index',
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
      { pagePath: 'pages/home/index', text: '今日' },
      { pagePath: 'pages/timeline/index', text: '时间轴' },
      { pagePath: 'pages/stats/index', text: '统计' },
      { pagePath: 'pages/settings/index', text: '设置' },
    ],
  },
})
