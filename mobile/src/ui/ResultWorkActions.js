import React,{useLayoutEffect,useRef,useState} from 'react';
import {Keyboard,StyleSheet,Text,View} from 'react-native';
import {AppDialog,useAppDialog} from './AppDialog';
import {useGoSheetActionGuard} from './GoSheet';
import {Action,Frost,Note,Sheet,Type,useInk} from './kit';
import {selectionClick} from './goHaptics';
import {summarizeError} from './model';

const promptOf=item=>typeof item?.prompt==='string'&&item.prompt.trim()?item.prompt:null;
const photoFileOf=photo=>typeof photo?.item.media?.file==='string'&&photo.item.media.file.trim()&&
  !/[\\/:\s]/.test(photo.item.media.file)&&!photo.originalUnavailable?photo.item.media.file:null;

// The refs make activation, confirmation and locking synchronous even before
// React commits the new menu, dialog or disabled controls.
export function useResultWorkActions({photos,active,resultsBackRef,onDeleteWorks,onShareWork,onCopyPrompt}){
  const [menu,setMenu]=useState(null),menuRef=useRef(null);
  const [selection,setSelection]=useState(null),selectedRef=useRef(null);
  const [busy,setBusy]=useState(false),operation=useRef(null);
  const [notice,setNotice]=useState(null),live=useRef(true),current=useRef(null);
  const dialog=useAppDialog();
  const latest={photos,active,onDeleteWorks,onShareWork,onCopyPrompt};
  const putMenu=next=>{menuRef.current=next;setMenu(next);};
  const putSelection=next=>{selectedRef.current=next;setSelection(next);};
  const lookup=id=>current.current?.photos.get(id);
  const dismissMenu=entry=>{if(menuRef.current===entry)putMenu(null);};
  const exitSelection=()=>{if(!operation.current){putSelection(null);setNotice(null);}};
  useLayoutEffect(()=>{
    live.current=true;
    return ()=>{live.current=false;};
  },[]);
  useLayoutEffect(()=>{
    current.current=latest;
    if(!active){
      if(menuRef.current)putMenu(null);
      if(selectedRef.current)putSelection(null);
      dialog.dismiss();
    }else{
      if(menuRef.current&&!photos.has(menuRef.current.id))putMenu(null);
      const prior=selectedRef.current;
      if(prior){
        const remaining=new Set([...prior].filter(id=>photos.has(id)));
        if(remaining.size!==prior.size)putSelection(remaining);
      }
    }
  });
  useLayoutEffect(()=>{
    if(!resultsBackRef)return;
    const back=()=>{
      if(!current.current?.active)return false;
      if(operation.current?.phase==='confirm'){dialog.dismiss();return true;}
      if(menuRef.current){dismissMenu(menuRef.current);return true;}
      if(operation.current?.phase==='delete')return true;
      if(selectedRef.current){exitSelection();return true;}
      return false;
    };
    resultsBackRef.current=back;
    return ()=>{if(resultsBackRef.current===back)resultsBackRef.current=null;};
  },[resultsBackRef,dialog.dismiss]);

  const onLongPress=id=>{
    const c=current.current;
    if(!c?.active||operation.current||menuRef.current||!lookup(id)||!(c.onDeleteWorks||c.onShareWork||c.onCopyPrompt))return;
    Keyboard.dismiss();selectionClick();setNotice(null);
    if(c.onDeleteWorks)putSelection(new Set([...(selectedRef.current||[]),id]));
    putMenu({id});
  };
  const onPressPhoto=(id,onView)=>{
    if(!current.current?.active||operation.current||menuRef.current)return;
    const photo=lookup(id);
    if(!photo)return;
    const prior=selectedRef.current;
    if(!prior){onView?.(photo.item);return;}
    const next=new Set(prior);
    if(next.has(id))next.delete(id);else next.add(id);
    putSelection(next);setNotice(null);
  };
  const requestDelete=async(entry)=>{
    const c=current.current;
    if(!c?.active||!c.onDeleteWorks||operation.current||menuRef.current!==(entry||null))return;
    const ids=Object.freeze((entry?[entry.id]:[...(selectedRef.current||[])]).filter(id=>c.photos.has(id)));
    if(!ids.length)return;
    const ticket={phase:'confirm'};operation.current=ticket;
    setNotice(null);setBusy(true);if(entry)dismissMenu(entry);
    const single=ids.length===1;
    try{
      const accepted=await dialog.show({title:single?'删除这张作品？':`删除所选 ${ids.length} 张作品？`,
        message:'仅移除本次选定的本机作品，并清理不再使用的应用内图片文件。草稿引用、其他作品、任务及已另存到系统相册的原件不受影响。',confirmLabel:'删除',destructive:true});
      if(!accepted||!live.current||!current.current?.active)return;
      ticket.phase='delete';
      // Never rebuild this list from the selection or the refreshed grid.
      if(await c.onDeleteWorks(ids)===false)throw Error('未能删除所选作品，请重试。');
      if(!live.current)return;
      if(selectedRef.current){
        const remaining=new Set([...selectedRef.current].filter(id=>!ids.includes(id)));
        putSelection(remaining.size?remaining:null);
      }
      setNotice({text:`已删除 ${ids.length} 张作品。`});
    }catch(e){if(live.current)setNotice({danger:true,text:summarizeError(e,'未能删除所选作品，请重试。')});}
    finally{operation.current=null;if(live.current)setBusy(false);}
  };
  const runMenuAction=async(entry,kind)=>{
    const c=current.current;
    if(!c?.active||operation.current||menuRef.current!==entry)return;
    const photo=lookup(entry.id),copy=kind==='copy';
    const value=copy?promptOf(photo?.item):photoFileOf(photo);
    const action=copy?c.onCopyPrompt:c.onShareWork;
    if(!value||!action)return;
    operation.current={phase:kind};setNotice(null);setBusy(true);dismissMenu(entry);
    // Leaving the menu for a single-work action should not strand a fresh
    // one-item selection; closing it explicitly is how to continue selecting.
    if(selectedRef.current?.size===1&&selectedRef.current.has(entry.id))putSelection(null);
    try{
      if(await action(value)===false)throw Error(copy?'没有复制提示词。':'没有打开系统分享。');
      if(live.current)setNotice({text:copy?'已复制提示词。':'已打开系统分享。'});
    }catch(e){if(live.current)setNotice({danger:true,text:summarizeError(e,copy?'未能复制提示词，请重试。':'无法分享这张本机图片。')});}
    finally{operation.current=null;if(live.current)setBusy(false);}
  };

  const menuPhoto=menu&&photos.get(menu.id);
  const overlays=<>{menuPhoto&&active&&<Sheet title="作品操作" testID="results-work-menu" closeText="关闭作品操作" onClose={()=>dismissMenu(menu)}>
    <WorkMenu canDelete={!!onDeleteWorks} canShare={!!onShareWork&&!!photoFileOf(menuPhoto)} canCopy={!!onCopyPrompt&&!!promptOf(menuPhoto.item)}
      onDelete={()=>void requestDelete(menu)} onShare={()=>void runMenuAction(menu,'share')} onCopy={()=>void runMenuAction(menu,'copy')}
      onMulti={()=>dismissMenu(menu)}/>
  </Sheet>}<AppDialog dialog={dialog}/></>;
  return {selection,busy,notice,onLongPress,onPressPhoto,exitSelection,requestDelete,overlays};
}

function WorkMenu({canDelete,canShare,canCopy,onDelete,onShare,onCopy,onMulti}){
  const guard=useGoSheetActionGuard();
  const option=(testID,text,icon,enabled,onPress,kind)=>
    <Action {...{testID,text,icon,kind}} disabled={!enabled} onPress={()=>{if(guard())onPress();}}/>;
  return <View style={s.menu}>
    {option('results-menu-delete','删除','trash',canDelete,onDelete,'danger')}
    {option('results-menu-share','分享','share',canShare,onShare)}
    {!canShare&&<Note>没有可分享的原图。</Note>}
    {option('results-menu-copy-prompt','复制提示词','copy',canCopy,onCopy)}
    {!canCopy&&<Note>没有可复制的提示词。</Note>}
    {canDelete&&option('results-menu-multiselect','继续多选','check',true,onMulti)}
    {canDelete&&<Note>已选中这张作品，关闭后可勾选更多。</Note>}
  </View>;
}

export function WorkSelectionBar({count,busy,bottom,onLayout,onCancel,onDelete}){
  const t=useInk();
  return <View testID="results-selection-bar" onLayout={onLayout} style={[s.selection,{bottom,backgroundColor:t.sheet,borderColor:t.line}]}>
    <Frost variant="button" radius={22} lift={0}/>
    <Text testID="results-selection-count" accessibilityLiveRegion="polite" style={[Type.label,{color:t.ink}]}>已选 {count} 张</Text>
    <View style={s.buttons}>
      <Action text="取消" compact disabled={busy} testID="results-selection-cancel" onPress={onCancel}/>
      <Action text="删除所选" icon="trash" kind="danger" compact disabled={busy||!count} testID="results-selection-delete" onPress={onDelete}/>
    </View>
  </View>;
}

const s=StyleSheet.create({
  menu:{gap:4},selection:{position:'absolute',zIndex:2,left:16,right:16,borderRadius:22,borderWidth:StyleSheet.hairlineWidth,
    minHeight:48,flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',paddingHorizontal:12,columnGap:7},
  buttons:{flexDirection:'row',flexWrap:'wrap',gap:4},
});
