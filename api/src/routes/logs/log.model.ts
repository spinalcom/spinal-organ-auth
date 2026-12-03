/*
 * Copyright 2022 SpinalCom - www.spinalcom.com
 * 
 * This file is part of SpinalCore.
 * 
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
 * carefully.
 * 
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 * 
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */

/**
 *
 *
 * @export
 * @interface ILog
 */
export interface ILog {
  id: string;
  type: string;
  name: string;
  date: number;
  category: string;
  event: string;
  action: string;
  outcome: "success" | "failure" | "completed";
  message: string;
  changes: string[];
  actor: {
    actorId: string;
    actorName: string;
    actorType: string;
  };
  subject: {
    subjectId: string;
    subjectName: string;
    subjectType: string;
  };
  parentsInfo: {
    parent: {
      id: string;
      type: string;
      name: string;
    };
    Gparent: {
      id: string;
      type: string;
      name: string;
    }
  }
}

