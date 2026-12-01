import React,{useState} from 'react';
import {Linking,Text} from 'react-native';
import {Action,Label,Type,useInk} from '../ui/kit';
import {NAVXD_PUBLIC_FILTERS_URL} from './catalog';

export function NavxdAdvanced(){
  const t=useInk(),[failed,setFailed]=useState(false);
  async function open(){
    setFailed(false);
    try{await Linking.openURL(NAVXD_PUBLIC_FILTERS_URL);}
    catch{setFailed(true);}
  }
  return <>
    <Label>应用内支持风格、模型、生成方式、收录性质。任务等高级分类请在 NavXD 原站使用。</Label>
    <Action text="打开 NavXD 原站高级筛选" kind="plain" compact onPress={open} testID="navxd-advanced-link"/>
    {failed&&<Text accessibilityLiveRegion="polite" style={[Type.caption,{color:t.warn}]}>无法打开 NavXD 原站，请稍后重试。</Text>}
  </>;
}
